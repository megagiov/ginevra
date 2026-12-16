import SwiftUI

// App Palestra per iPhone.
//
// Dentro c'e' la Palestra di sempre (la pagina web pubblicata), mostrata in
// una WKWebView. Questa app aggiunge quello che una pagina web non puo' fare:
// - fa partire l'allenamento sull'Apple Watch e riceve il battito in diretta
// - a fine allenamento legge da Salute il battito completo
// - vibra a fine recupero, sul telefono e sul polso
// - pannello Musica: volume, uscita audio, Apple Music, altre app
// - tiene lo schermo acceso
@main
struct PalestraApp: App {
    @StateObject private var model = AppModel()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(model)
                .preferredColorScheme(.dark)
        }
    }
}

struct RootView: View {
    @EnvironmentObject var model: AppModel

    var body: some View {
        ZStack {
            Color(red: 11 / 255, green: 13 / 255, blue: 17 / 255).ignoresSafeArea()
            WebView(model: model).ignoresSafeArea()
        }
        .sheet(isPresented: $model.showMusic) {
            MusicPanel()
                .presentationDetents([.medium, .large])
        }
        .sheet(item: $model.shareItem) { item in
            ShareSheet(items: item.items)
        }
    }
}

/// Il menu Condividi di iOS (per il backup e per mandare il testo ad altre app).
struct ShareSheet: UIViewControllerRepresentable {
    let items: [Any]

    func makeUIViewController(context: Context) -> UIActivityViewController {
        UIActivityViewController(activityItems: items, applicationActivities: nil)
    }

    func updateUIViewController(_ controller: UIActivityViewController, context: Context) {}
}

struct ShareItem: Identifiable {
    let id = UUID()
    let items: [Any]
}
