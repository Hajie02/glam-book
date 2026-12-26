import SwiftUI
import WebKit

@main
struct GlamBookApp: App {
    var body: some Scene {
        WindowGroup {
            GlamBookView().ignoresSafeArea()
        }
    }
}

struct GlamBookView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> BookController {
        BookController()
    }

    func updateUIViewController(_ controller: BookController, context: Context) {}
}

@MainActor
final class BookController: UIViewController, WKNavigationDelegate, WKUIDelegate {
    private let page: URL = {
        #if DEBUG && targetEnvironment(simulator)
        if let port = ProcessInfo.processInfo.environment["GLAM_BOOK_PORT"].flatMap(UInt16.init) {
            return URL(string: "http://127.0.0.1:\(port)/")!
        }
        #endif
        return URL(string: "https://hajie02.github.io/glam-book/")!
    }()

    private lazy var browser: WKWebView = {
        let config = WKWebViewConfiguration()
        // App-bound browsing lets the existing service worker cache Glam Book for offline use.
        config.limitsNavigationsToAppBoundDomains = true
        config.userContentController.addScriptMessageHandler(
            AppleChat(page: page), contentWorld: .page, name: "glamBookAI"
        )
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        return webView
    }()

    override func loadView() {
        view = browser
        browser.load(URLRequest(url: page))
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        guard let url = action.request.url else { return .cancel }
        if action.targetFrame?.isMainFrame == true && url == page { return .allow }
        if action.navigationType == .linkActivated,
           let scheme = url.scheme, ["https", "tel", "sms", "mailto"].contains(scheme) {
            await UIApplication.shared.open(url)
        }
        return .cancel
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        guard (error as NSError).code != NSURLErrorCancelled else { return }
        let alert = UIAlertController(title: "Couldn’t load Glam Book", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Try Again", style: .default) { [weak self] _ in
            guard let self else { return }
            browser.load(URLRequest(url: page))
        })
        present(alert, animated: true)
    }

    // The existing backup restore flow needs a confirmation before replacing records.
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                 initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        let alert = UIAlertController(title: "Glam Book", message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}
