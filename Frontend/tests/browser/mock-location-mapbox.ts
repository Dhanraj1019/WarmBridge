/** Synthetic SDK boundary for local UI checks. No WebGL, tiles, token or provider traffic. */
type Point = { lng: number; lat: number };
type Listener = (event?: { lngLat: Point }) => void;
class FixtureMap {
  container: HTMLElement;
  events: Record<string, Listener> = {};
  centre: Point = { lng: 75.8, lat: 26.9 };
  constructor(options: { container: HTMLElement }) {
    this.container = options.container;
    this.container.style.background =
      "repeating-linear-gradient(0deg,#e8eff5 0px,#e8eff5 47px,#d8e2e9 48px,#d8e2e9 49px)";
    const text = document.createElement("p");
    text.textContent = "Synthetic Mapbox fixture — no live map requests";
    text.style.cssText = "padding:12px;font-size:12px;color:#527a94";
    this.container.append(text);
    this.container.addEventListener("click", () =>
      this.events.click?.({ lngLat: this.centre }),
    );
    Object.assign(window, { __fixtureMap: this });
    setTimeout(() => this.events.load?.(), 0);
  }
  on(name: string, listener: Listener) {
    this.events[name] = listener;
    return this;
  }
  addControl() {
    return this;
  }
  resize() {
    return this;
  }
  jumpTo() {
    return this;
  }
  getCenter() {
    return this.centre;
  }
  setCenter(point: [number, number]) {
    this.centre = { lng: point[0], lat: point[1] };
    return this;
  }
  remove() {
    this.container.replaceChildren();
  }
}
class FixtureMarker {
  point: Point = { lng: 0, lat: 0 };
  events: Record<string, () => void> = {};
  element = document.createElement("button");
  constructor() {
    this.element.type = "button";
    this.element.textContent = "●";
    this.element.setAttribute("aria-label", "Synthetic selected marker");
    this.element.style.cssText =
      "position:absolute;left:50%;top:50%;font-size:30px;color:#c58b39;background:white;border-radius:50%;width:44px;height:44px";
    Object.assign(window, { __fixtureMarker: this });
  }
  setLngLat(point: [number, number]) {
    this.point = { lng: point[0], lat: point[1] };
    return this;
  }
  getLngLat() {
    return this.point;
  }
  addTo(map: FixtureMap) {
    map.container.style.position = "relative";
    map.container.append(this.element);
    return this;
  }
  remove() {
    this.element.remove();
    return this;
  }
  on(name: string, listener: () => void) {
    this.events[name] = listener;
    return this;
  }
  setDraggable() {
    return this;
  }
}
export default {
  Map: FixtureMap,
  Marker: FixtureMarker,
  NavigationControl: class {},
};
