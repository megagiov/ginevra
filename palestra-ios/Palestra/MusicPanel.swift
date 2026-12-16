import SwiftUI
import MediaPlayer
import AVKit

/// Pannello Musica: volume, uscita audio, Apple Music e scorciatoie per le
/// altre app.
///
/// Limite di Apple: un'app puo' comandare solo la musica dell'app Musica
/// (Apple Music). Spotify e le altre si aprono con un tocco; play, pausa e
/// brano avanti li comandi poi dal Watch, nella pagina "In riproduzione".
struct MusicPanel: View {
    @StateObject private var player = MusicController()
    @State private var showPicker = false
    @State private var showPlaylists = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 22) {
                    nowPlaying
                    controls
                    volume
                    library
                    otherApps
                }
                .padding(20)
            }
            .navigationTitle("Musica")
            .navigationBarTitleDisplayMode(.inline)
        }
        .sheet(isPresented: $showPicker) {
            MediaPicker { collection in player.play(collection) }
                .ignoresSafeArea()
        }
        .sheet(isPresented: $showPlaylists) {
            PlaylistList { playlist in
                player.play(playlist)
                showPlaylists = false
            }
        }
        .onAppear { player.refresh() }
    }

    // MARK: pezzi

    private var nowPlaying: some View {
        VStack(spacing: 4) {
            Text(player.title ?? "Niente in riproduzione su Apple Music")
                .font(.title3.weight(.semibold))
                .multilineTextAlignment(.center)
                .lineLimit(2)
            if let artist = player.artist {
                Text(artist).font(.body).foregroundStyle(.secondary).lineLimit(1)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private var controls: some View {
        HStack(spacing: 34) {
            bigButton("backward.fill", label: "Brano prima") { player.previous() }
            bigButton(player.isPlaying ? "pause.fill" : "play.fill",
                      label: player.isPlaying ? "Pausa" : "Play", size: 34) { player.toggle() }
            bigButton("forward.fill", label: "Brano dopo") { player.next() }
        }
    }

    private var volume: some View {
        VStack(spacing: 12) {
            HStack(spacing: 16) {
                bigButton("speaker.minus.fill", label: "Volume giu'") { VolumeControl.shared.step(-1) }
                VolumeSlider().frame(height: 34)
                bigButton("speaker.plus.fill", label: "Volume su") { VolumeControl.shared.step(1) }
            }
            HStack {
                Text("Uscita audio").foregroundStyle(.secondary)
                Spacer()
                RoutePicker().frame(width: 44, height: 44)
            }
        }
        .padding(16)
        .background(RoundedRectangle(cornerRadius: 16).fill(Color.white.opacity(0.07)))
    }

    private var library: some View {
        VStack(spacing: 10) {
            wideButton("music.note.list", "Le mie playlist") { showPlaylists = true }
            wideButton("music.note", "Scegli brani dalla libreria") { showPicker = true }
            wideButton("shuffle", "Riproduci tutto in casuale") { player.shuffleAll() }
        }
    }

    private var otherApps: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Apri un'altra app").font(.headline)
            HStack(spacing: 10) {
                appButton("Spotify", "spotify:")
                appButton("Musica", "music:")
                appButton("YouTube Music", "youtubemusic:")
            }
            Text("Con le altre app comandi play, pausa e brani dal Watch, nella pagina \"In riproduzione\".")
                .font(.footnote).foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func bigButton(_ symbol: String, label: String, size: CGFloat = 26,
                           action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.system(size: size, weight: .bold))
                .frame(width: 64, height: 64)
                .background(Circle().fill(Color.white.opacity(0.1)))
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func wideButton(_ symbol: String, _ title: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Label(title, systemImage: symbol)
                .font(.title3.weight(.semibold))
                .frame(maxWidth: .infinity, minHeight: 56)
        }
        .buttonStyle(.bordered)
    }

    private func appButton(_ title: String, _ url: String) -> some View {
        Button {
            if let u = URL(string: url) { UIApplication.shared.open(u) }
        } label: {
            Text(title).font(.body.weight(.semibold)).frame(maxWidth: .infinity, minHeight: 50)
        }
        .buttonStyle(.bordered)
    }
}

// MARK: - Apple Music

@MainActor
final class MusicController: ObservableObject {
    private let player = MPMusicPlayerController.systemMusicPlayer
    @Published var title: String?
    @Published var artist: String?
    @Published var isPlaying = false
    private var observers: [NSObjectProtocol] = []

    init() {
        player.beginGeneratingPlaybackNotifications()
        let nc = NotificationCenter.default
        for name in [Notification.Name.MPMusicPlayerControllerNowPlayingItemDidChange,
                     Notification.Name.MPMusicPlayerControllerPlaybackStateDidChange] {
            observers.append(nc.addObserver(forName: name, object: player, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.refresh() }
            })
        }
        refresh()
    }

    deinit {
        observers.forEach { NotificationCenter.default.removeObserver($0) }
    }

    func refresh() {
        let item = player.nowPlayingItem
        title = item?.title
        artist = item?.artist
        isPlaying = player.playbackState == .playing
    }

    func toggle() {
        if player.playbackState == .playing { player.pause() } else { player.play() }
        refresh()
    }

    func next() { player.skipToNextItem() }
    func previous() { player.skipToPreviousItem() }

    func play(_ collection: MPMediaItemCollection) {
        player.setQueue(with: collection)
        player.play()
    }

    func play(_ playlist: MPMediaPlaylist) {
        player.setQueue(with: playlist)
        player.play()
    }

    func shuffleAll() {
        MPMediaLibrary.requestAuthorization { status in
            guard status == .authorized else { return }
            DispatchQueue.main.async {
                self.player.setQueue(with: MPMediaQuery.songs())
                self.player.shuffleMode = .songs
                self.player.play()
            }
        }
    }
}

/// Le playlist della libreria.
struct PlaylistList: View {
    let onPick: (MPMediaPlaylist) -> Void
    @State private var playlists: [MPMediaPlaylist] = []
    @State private var denied = false

    var body: some View {
        NavigationStack {
            List {
                if denied {
                    Text("Per vedere le playlist consenti l'accesso a Musica in Impostazioni > Palestra.")
                } else if playlists.isEmpty {
                    Text("Nessuna playlist nella libreria.")
                }
                ForEach(playlists, id: \.persistentID) { p in
                    Button {
                        onPick(p)
                    } label: {
                        VStack(alignment: .leading) {
                            Text(p.name ?? "Playlist").font(.title3)
                            Text("\(p.count) brani").font(.footnote).foregroundStyle(.secondary)
                        }
                        .padding(.vertical, 6)
                    }
                }
            }
            .navigationTitle("Playlist")
        }
        .onAppear {
            MPMediaLibrary.requestAuthorization { status in
                DispatchQueue.main.async {
                    guard status == .authorized else { denied = true; return }
                    playlists = (MPMediaQuery.playlists().collections as? [MPMediaPlaylist] ?? [])
                        .filter { $0.count > 0 }
                }
            }
        }
    }
}

/// Scelta di brani dalla libreria (schermata di sistema).
struct MediaPicker: UIViewControllerRepresentable {
    let onPick: (MPMediaItemCollection) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onPick: onPick) }

    func makeUIViewController(context: Context) -> MPMediaPickerController {
        let picker = MPMediaPickerController(mediaTypes: .music)
        picker.allowsPickingMultipleItems = true
        picker.showsCloudItems = true
        picker.prompt = "Scegli cosa ascoltare"
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(_ controller: MPMediaPickerController, context: Context) {}

    final class Coordinator: NSObject, MPMediaPickerControllerDelegate {
        let onPick: (MPMediaItemCollection) -> Void
        init(onPick: @escaping (MPMediaItemCollection) -> Void) { self.onPick = onPick }

        func mediaPicker(_ picker: MPMediaPickerController, didPickMediaItems collection: MPMediaItemCollection) {
            onPick(collection)
            picker.dismiss(animated: true)
        }

        func mediaPickerDidCancel(_ picker: MPMediaPickerController) {
            picker.dismiss(animated: true)
        }
    }
}

// MARK: - volume

/// Il volume di sistema. iOS lo lascia cambiare solo dal suo cursore
/// (MPVolumeView): i pulsanti + e - muovono quel cursore.
final class VolumeControl {
    static let shared = VolumeControl()
    let view = MPVolumeView(frame: .zero)

    private var slider: UISlider? { view.subviews.compactMap { $0 as? UISlider }.first }

    func step(_ direction: Int) {
        guard let s = slider else { return }
        let value = min(1, max(0, s.value + Float(direction) * 0.0625))
        s.setValue(value, animated: true)
        s.sendActions(for: .valueChanged)
        s.sendActions(for: .touchUpInside)
    }
}

struct VolumeSlider: UIViewRepresentable {
    func makeUIView(context: Context) -> MPVolumeView {
        let v = VolumeControl.shared.view
        v.tintColor = .systemOrange
        return v
    }

    func updateUIView(_ view: MPVolumeView, context: Context) {}
}

/// Pulsante di sistema per scegliere dove suona: telefono, AirPods, casse.
struct RoutePicker: UIViewRepresentable {
    func makeUIView(context: Context) -> AVRoutePickerView {
        let v = AVRoutePickerView()
        v.tintColor = .white
        v.activeTintColor = .systemOrange
        return v
    }

    func updateUIView(_ view: AVRoutePickerView, context: Context) {}
}
