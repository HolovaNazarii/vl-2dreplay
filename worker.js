// Runs the converter off the main thread, so the page stays responsive.
import { dotnet } from './_framework/dotnet.js';

const ready = (async () => {
  const { getAssemblyExports, getConfig } = await dotnet.create();
  const exports = await getAssemblyExports(getConfig().mainAssemblyName);
  return exports.VrfConvert.WebConverter;
})();

self.onmessage = async ({ data: { file, id } }) => {
  try {
    const converter = await ready;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const [replay, meta] = converter.Convert(bytes, id, file.lastModified);
    self.postMessage({ id, replay, meta });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message ?? err) });
  }
};
