import FoundationModels
import WebKit

@MainActor
final class AppleChat: NSObject, WKScriptMessageHandlerWithReply {
    private let page: URL
    private var session: LanguageModelSession?

    init(page: URL) {
        self.page = page
    }

    private var status: String {
        switch SystemLanguageModel.default.availability {
        case .available: "available"
        case .unavailable(.appleIntelligenceNotEnabled): "disabled"
        case .unavailable(.modelNotReady): "preparing"
        case .unavailable(.deviceNotEligible): "unsupported"
        case .unavailable: "unavailable"
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url == page,
              message.webView?.url == page, let request = message.body as? [String: String] else {
            replyHandler(nil, "Invalid Glam Book request")
            return
        }

        switch request["action"] {
        case "reset":
            session = nil
            replyHandler(status, nil)
        case "status":
            replyHandler(status, nil)
        case "ask":
            guard status == "available", let text = request["text"], !text.isEmpty,
                  text.utf16.count <= 2000, session?.isResponding != true else {
                replyHandler(nil, "Apple Intelligence is unavailable")
                return
            }
            let chat = session ?? LanguageModelSession(instructions: """
                Help a freelance makeup artist with questions and drafting client messages.
                Answer briefly in plain text. Preserve placeholders like Person 1 exactly.
                You cannot read records or perform actions. Never invent client or booking
                details or claim that you saved, changed, sent or scheduled anything.
                """)
            session = chat
            Task {
                do {
                    let answer = try await chat.respond(to: text, options: GenerationOptions(maximumResponseTokens: 400))
                    replyHandler(["text": answer.content], nil)
                } catch {
                    if self.session === chat { self.session = nil }
                    replyHandler(Self.failureResponse(error), nil)
                }
            }
        default:
            replyHandler(nil, "Unknown action")
        }
    }

    private static func failureResponse(_ error: Error) -> [String: String] {
        switch error {
        case LanguageModelSession.GenerationError.exceededContextWindowSize:
            ["error": "The chat reached its limit. Ask again to start a new conversation."]
        case LanguageModelSession.GenerationError.unsupportedLanguageOrLocale:
            ["error": "Try a language supported by Apple Intelligence."]
        case LanguageModelSession.GenerationError.guardrailViolation, LanguageModelSession.GenerationError.refusal:
            ["error": "Apple Intelligence couldn’t answer that question. Try rephrasing it."]
        case LanguageModelSession.GenerationError.assetsUnavailable:
            ["status": "preparing", "error": "Try again after the model finishes downloading."]
        default:
            ["status": "unavailable", "error": "Apple Intelligence couldn’t answer right now. You can still ask about your bookings."]
        }
    }
}
