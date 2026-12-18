// Freistellen am Handy im Hintergrund (eigener Prozess-Strang): so bleibt die Seite beim Rechnen bedienbar.
// Bekommt die vorbereiteten Bildzahlen, rechnet mit dem kleinen Modell (vendor/ai/u2netp-1) und gibt die Maske zurück.
self.onmessage = async (e) => {
  const { base, input, size } = e.data;
  try {
    const dir = new URL('vendor/ai/clip-3.0.2/', base).href;
    const T = await import(dir + 'transformers.min.js');
    T.env.backends.onnx.wasm.wasmPaths = dir;
    T.env.allowLocalModels = true;
    T.env.localModelPath = new URL('vendor/ai/', base).href;
    const model = await T.AutoModel.from_pretrained('u2netp-1', {
      dtype: 'fp32', device: 'wasm',
      progress_callback: (p) => { if (p.status === 'progress' && /\.onnx$/.test(p.file)) self.postMessage({ progress: p.progress / 100 }); },
    });
    self.postMessage({ progress: null });
    const out = await model({ 'input.1': new T.Tensor('float32', input, [1, 3, size, size]) });
    const mask = Float32Array.from(Object.values(out)[0].data);
    self.postMessage({ mask }, [mask.buffer]);
  } catch (err) {
    self.postMessage({ error: String((err && err.message) || err) });
  }
};
