# Herkunft des kleinen Freistell-Modells (nur Handy-Browser)

- **Modell:** U²-Net, kleine Fassung „u2netp“ (Qin u. a., https://github.com/xuebinqin/U-2-Net), Lizenz Apache 2.0 (`LICENSE` hier).
- **ONNX-Datei:** aus den Veröffentlichungen von rembg (https://github.com/danielgatis/rembg, Release v0.0.0, `u2netp.onnx`), geladen am 18.12.2026.
- **Größe:** 4.574.861 Byte
- **MD5:** `8e83ca70e441ab06c318d82300c84806` (stimmt mit der in rembg angegebenen überein)
- **SHA-256:** `309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8`

Warum: Am Handy beendet der Browser die Seite beim großen Modell (rund 2 GB Arbeitsspeicher). Dieses braucht einen Bruchteil davon,
schneidet bei unruhigem Hintergrund aber weniger sauber. Die iPhone-App und der Computer nutzen es nicht.
