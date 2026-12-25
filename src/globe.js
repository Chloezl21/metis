// Cesium viewer with keyless basemaps and GLSL "sensor looks".
import * as Cesium from 'cesium';
import 'cesium/Build/Cesium/Widgets/widgets.css';

const ESRI = 'https://services.arcgisonline.com/ArcGIS/rest/services';
export const BASEMAPS = {
  dark: {
    label: 'Dark',
    layers: [
      { url: `${ESRI}/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}`, max: 16, credit: 'Esri, HERE, Garmin, © OpenStreetMap contributors' },
      { url: `${ESRI}/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}`, max: 16, credit: '' },
    ],
  },
  satellite: {
    label: 'Satellite',
    layers: [{ url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`, max: 19, credit: 'Esri, Vantor, Earthstar Geographics, and the GIS User Community' }],
  },
  offline: {
    label: 'Offline',
    // Natural Earth II, bundled with Cesium: works with no network at all.
    tms: 'Assets/Textures/NaturalEarthII',
  },
  ocean: {
    label: 'Ocean',
    layers: [
      { url: `${ESRI}/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}`, max: 13, credit: 'Esri, GEBCO, NOAA, National Geographic, DeLorme, HERE' },
      { url: `${ESRI}/Ocean/World_Ocean_Reference/MapServer/tile/{z}/{y}/{x}`, max: 13, credit: '' },
    ],
  },
};
const SEAMARKS = { url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', max: 18, credit: 'Seamarks © OpenSeaMap contributors' };

export function createGlobe(container) {
  Cesium.Ion.defaultAccessToken = '';
  const viewer = new Cesium.Viewer(container, {
    baseLayer: false,
    baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false,
    navigationHelpButton: false, animation: false, timeline: false, fullscreenButton: false,
    infoBox: false, selectionIndicator: false, creditContainer: document.createElement('div'),
    terrainProvider: new Cesium.EllipsoidTerrainProvider(),
    contextOptions: { webgl: { preserveDrawingBuffer: true } },
    msaaSamples: 4,
  });
  const { scene } = viewer;
  scene.globe.baseColor = Cesium.Color.fromCssColorString('#06121c');
  scene.backgroundColor = Cesium.Color.fromCssColorString('#020509');
  scene.globe.showGroundAtmosphere = true;
  scene.fog.enabled = false;
  scene.screenSpaceCameraController.minimumZoomDistance = 40;
  scene.globe.maximumScreenSpaceError = 1.5;
  viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(60, 18, 22_000_000) });

  let baseLayers = [];
  let seamarks = null;
  function setBasemap(id) {
    for (const l of baseLayers) viewer.imageryLayers.remove(l, true);
    const map = BASEMAPS[id] || BASEMAPS.dark;
    if (map.tms) {
      const layer = Cesium.ImageryLayer.fromProviderAsync(
        Cesium.TileMapServiceImageryProvider.fromUrl(Cesium.buildModuleUrl(map.tms)),
      );
      viewer.imageryLayers.add(layer, 0);
      baseLayers = [layer];
    } else {
      baseLayers = map.layers.map((spec, i) =>
        viewer.imageryLayers.addImageryProvider(
          new Cesium.UrlTemplateImageryProvider({ url: spec.url, maximumLevel: spec.max, credit: spec.credit }),
          i,
        ),
      );
    }
    if (seamarks) viewer.imageryLayers.raiseToTop(seamarks);
  }
  function setSeamarks(on) {
    if (on && !seamarks) {
      seamarks = viewer.imageryLayers.addImageryProvider(
        new Cesium.UrlTemplateImageryProvider({ url: SEAMARKS.url, maximumLevel: SEAMARKS.max, minimumLevel: 0, credit: SEAMARKS.credit }),
      );
    } else if (!on && seamarks) {
      viewer.imageryLayers.remove(seamarks, true);
      seamarks = null;
    }
  }

  const modes = createModes(scene);
  return { viewer, Cesium, setBasemap, setSeamarks, setMode: modes.set };
}

// ---------- sensor looks ----------
const HEADER = `
uniform sampler2D colorTexture;
uniform float time;
in vec2 v_textureCoordinates;
float rand(vec2 co){ return fract(sin(dot(co, vec2(12.9898,78.233))) * 43758.5453); }
float luma(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
`;
const SHADERS = {
  nvg: `${HEADER}
void main(){
  vec2 uv = v_textureCoordinates;
  float l = luma(texture(colorTexture, uv).rgb);
  l = pow(l, 0.75) * 1.7;
  float n = (rand(uv * vec2(1920.0, 1080.0) + time) - 0.5) * 0.12;
  float vig = smoothstep(0.85, 0.35, distance(uv, vec2(0.5)));
  vec3 g = vec3(0.18, 1.0, 0.36) * (l + n) * vig;
  out_FragColor = vec4(g, 1.0);
}`,
  flir: `${HEADER}
vec3 ironbow(float t){
  t = clamp(t, 0.0, 1.0);
  vec3 a = vec3(0.0, 0.0, 0.05), b = vec3(0.35, 0.0, 0.55), c = vec3(0.9, 0.15, 0.15),
       d = vec3(1.0, 0.65, 0.0), e = vec3(1.0, 1.0, 0.85);
  if (t < 0.25) return mix(a, b, t / 0.25);
  if (t < 0.5) return mix(b, c, (t - 0.25) / 0.25);
  if (t < 0.75) return mix(c, d, (t - 0.5) / 0.25);
  return mix(d, e, (t - 0.75) / 0.25);
}
void main(){
  vec2 uv = v_textureCoordinates;
  vec3 c = texture(colorTexture, uv).rgb;
  // Warm things (bright, saturated markers) glow; water stays cold.
  float heat = luma(c) * 0.8 + max(c.r - c.b, 0.0) * 0.6;
  out_FragColor = vec4(ironbow(heat * 1.3), 1.0);
}`,
  crt: `${HEADER}
void main(){
  vec2 uv = v_textureCoordinates - 0.5;
  uv *= 1.0 + dot(uv, uv) * 0.12;
  uv += 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) { out_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float off = 0.0018;
  vec3 c = vec3(texture(colorTexture, uv + vec2(off, 0.0)).r, texture(colorTexture, uv).g, texture(colorTexture, uv - vec2(off, 0.0)).b);
  float scan = 0.82 + 0.18 * sin(uv.y * 900.0);
  float flicker = 0.97 + 0.03 * sin(time * 50.0);
  out_FragColor = vec4(c * scan * flicker * vec3(0.95, 1.05, 1.0), 1.0);
}`,
  noir: `${HEADER}
void main(){
  vec3 c = texture(colorTexture, v_textureCoordinates).rgb;
  float l = smoothstep(0.05, 0.85, luma(c));
  float g = (rand(v_textureCoordinates * 800.0 + time) - 0.5) * 0.06;
  out_FragColor = vec4(vec3(l + g), 1.0);
}`,
};
export const MODES = { normal: 'Normal', nvg: 'NVG', flir: 'FLIR', crt: 'CRT', noir: 'Noir' };

function createModes(scene) {
  let stage = null;
  const t0 = performance.now();
  return {
    set(id) {
      if (stage) { scene.postProcessStages.remove(stage); stage = null; }
      if (!SHADERS[id]) return;
      stage = new Cesium.PostProcessStage({
        fragmentShader: SHADERS[id],
        uniforms: { time: () => (performance.now() - t0) / 1000 },
      });
      scene.postProcessStages.add(stage);
    },
  };
}
