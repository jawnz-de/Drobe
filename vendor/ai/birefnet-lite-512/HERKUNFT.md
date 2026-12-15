# Herkunft des Freistell-Modells

Die Fotos werden im Browser mit **BiRefNet lite** freigestellt (siehe `upload.js`, `CUT_MODEL` und `CUT_REV`).
Die Datei selbst liegt nicht in diesem Projekt, sondern wird beim ersten Freistellen von Hugging Face geladen.
Damit man später beweisen kann, welche Datei gemeint war, steht hier ihre Herkunft.

- **Modell:** BiRefNet_lite von ZhengPeng7 (https://github.com/ZhengPeng7/BiRefNet, https://huggingface.co/ZhengPeng7/BiRefNet_lite)
- **Lizenz:** MIT (Copyright 2024 ZhengPeng). Die Lizenztexte der Umwandlung stehen in `LICENSE` in diesem Ordner.
- **Umwandlung für den Browser (ONNX, 512 Pixel, fp16):** Hugging Face `studioludens/birefnet-lite-512` (Studio Ludens V.O.F., MIT),
  Stand (Commit) `962e67969ec6acec9c19fab76acee4f5e22e990c`, Stand vom 13.10.2026.
- **Grundgerüst:** Swin (`model_type: swin` in der config.json), nicht DINOv3.
- **Trainingsdaten:** unter anderem DIS5K. Dessen Bedingungen erlauben nur nicht-kommerzielle Nutzung des Datensatzes.
  Die Anfrage an die Autoren läuft (Stand 15.12.2026). Antwort bitte hier festhalten.

## Dateien, die JAWNZ lädt (dtype fp16)

| Datei | Größe | SHA-256 |
|---|---|---|
| `onnx/model_fp16.onnx` | 98.484.532 Byte | `eff9216bb2f9d3f023d9c2b7196845a7485739ab1f231593633e4d2344ffc516` |
| `config.json` | 81 Byte | `561965f7aa366c48b95ab1c24220d59a718df4025c2ecb359dd5736ceb49e912` |
| `preprocessor_config.json` | 389 Byte | `a79663b311d8404dfb329f7b45bc9f970a0c155aeedae8ac15b6b77d76789613` |

Die Prüfsumme von `model_fp16.onnx` stimmt mit der von Hugging Face angegebenen überein (am 15.12.2026 heruntergeladen und verglichen).

## Eigene Kopie

Die 98-MB-Datei gehört nicht ins Git (bleibt für immer im öffentlichen Repository, kommt in die iPhone-App und passt nicht auf
Cloudflare Pages, dort gilt höchstens 25 MB pro Datei). Beim Umzug auf Cloudflare kommt sie in einen eigenen Speicher (R2).
Dann laden `upload.js` und die Datei dieselbe Adresse, und nichts hängt mehr an einem fremden Konto.
Prüfen mit: `shasum -a 256 model_fp16.onnx` (muss die Zahl oben ergeben).
