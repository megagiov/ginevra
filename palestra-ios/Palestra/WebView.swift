import SwiftUI
import WebKit

/// Indirizzo della Palestra pubblicata. Gli aggiornamenti della pagina
/// arrivano da soli, come nell'app aggiunta alla Home: non serve
/// reinstallare l'app per avere le novita'.
let palestraURL = URL(string: "https://megagiov.github.io/ginevra/palestra/")!

struct WebView: UIViewRepresentable {
    let model: AppModel

    func makeCoordinator() -> Coordinator { Coordinator(model: model) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        // Il service worker (app senza rete) funziona solo con i domini
        // dichiarati in WKAppBoundDomains (Config/Palestra-Info.plist).
        config.limitsNavigationsToAppBoundDomains = true
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()
        config.userContentController.add(context.coordinator, name: "palestra")

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 11 / 255, green: 13 / 255, blue: 17 / 255, alpha: 1)
        web.scrollView.backgroundColor = web.backgroundColor
        // I margini dello schermo (notch, barra in basso) li gestisce la pagina.
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsBackForwardNavigationGestures = false
        #if DEBUG
        if #available(iOS 16.4, *) { web.isInspectable = true }
        #endif
        model.webView = web
        web.load(URLRequest(url: palestraURL))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
        let model: AppModel

        init(model: AppModel) { self.model = model }

        // Messaggi dalla pagina (js/native.js).
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let body = message.body as? [String: Any] else { return }
            Task { @MainActor in self.model.handle(body) }
        }

        // Tutto quello che esce dalla Palestra (WhatsApp, Spotify, siti) si
        // apre fuori, nell'app giusta.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            if url.host == palestraURL.host || url.scheme == "about" || url.scheme == "blob" || url.scheme == "data" {
                return decisionHandler(.allow)
            }
            UIApplication.shared.open(url)
            decisionHandler(.cancel)
        }

        // Link con target="_blank" (es. "Invia su WhatsApp").
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url { UIApplication.shared.open(url) }
            return nil
        }

        // confirm() della pagina ("Chiudere l'allenamento?").
        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "Annulla", style: .cancel) { _ in completionHandler(false) })
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            Self.present(alert, or: { completionHandler(false) })
        }

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            Self.present(alert, or: completionHandler)
        }

        // Se la pagina si e' fermata (memoria piena in sottofondo), la ricarico.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
            webView.reload()
        }

        private static func present(_ alert: UIAlertController, or fallback: @escaping () -> Void) {
            let scene = UIApplication.shared.connectedScenes.first { $0.activationState == .foregroundActive } as? UIWindowScene
            guard var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController else {
                fallback()
                return
            }
            while let next = top.presentedViewController { top = next }
            top.present(alert, animated: true)
        }
    }
}
