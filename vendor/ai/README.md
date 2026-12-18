# Bildbausteine im eigenen Projekt (statt von jsDelivr)

- clip-3.0.2/: @huggingface/transformers 3.0.2 (Apache-2.0), Dateien aus dist/ des npm-Pakets und von onnxruntime-web.
  Nutzt die Bildsuche (CLIP) und das Freistellen.
- Die Modelle kommen von huggingface.co (nur Daten). Freistellen: studioludens/birefnet-lite-512 (MIT),
  eine 512er-Fassung von ZhengPeng7/BiRefNet_lite, auf einen festen Stand genagelt (CUT_REV in upload.js).
- u2netp-1/: kleines Freistell-Modell U²-Net (Apache-2.0), nur für Handy-Browser, siehe `u2netp-1/HERKUNFT.md`.

Bei einer neuen Version einen neuen Ordner anlegen (der Service Worker behält die Dateien dauerhaft).

Herkunft, Prüfsummen und Lizenz des Freistell-Modells: `birefnet-lite-512/HERKUNFT.md`.
