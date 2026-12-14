# Bildbausteine im eigenen Projekt (statt von jsDelivr)

- freistellen-1.5.5/: @imgly/background-removal 1.5.5 (AGPL-3.0), mit esbuild zu einer Datei gebündelt;
  die .wasm-Dateien stammen aus onnxruntime-web 1.18.0. resources.json zeigt für die Modelle weiter auf staticimgly.com (nur Daten).
- clip-3.0.2/: @huggingface/transformers 3.0.2 (Apache-2.0), Dateien aus dist/ des npm-Pakets und von onnxruntime-web.
  Die Modelle kommen weiter von huggingface.co (nur Daten).

Bei einer neuen Version einen neuen Ordner anlegen (der Service Worker behält die Dateien dauerhaft).
