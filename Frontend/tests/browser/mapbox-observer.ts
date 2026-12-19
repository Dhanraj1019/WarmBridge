// Browser-fixture-only observer. The renderer and WebGL implementation are real.
import * as sdk from "mapbox-gl/esm";
declare global {
  interface Window {
    __warmbridgeMaps: { map: InstanceType<typeof sdk.Map>; removed: boolean }[];
  }
}
class ObservedMap extends sdk.Map {
  constructor(options: ConstructorParameters<typeof sdk.Map>[0]) {
    super(options);
    const label = document.createElement("span");
    label.textContent = "LOCAL STYLE FIXTURE";
    label.style.cssText =
      "position:absolute;top:8px;left:60px;z-index:1;background:white;padding:2px 4px;font-size:10px;pointer-events:none";
    if (!new URLSearchParams(location.search).has("live"))
      this.getContainer().append(label);
    const record = { map: this, removed: false };
    (window.__warmbridgeMaps ??= []).push(record);
    this.on("remove", () => {
      record.removed = true;
    });
  }
}
export default { ...sdk, Map: ObservedMap };
