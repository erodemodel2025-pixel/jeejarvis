import React, { useEffect, useId, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { AssistantState, HudIntensity, ThemePreference, VoiceState } from '../types';
import { audioAnalyzer } from '../services/audioAnalyzer';

interface JarvisOrbProps {
  state: VoiceState;
  assistantState?: AssistantState;
  onOrbClick: () => void;
  reducedMotion?: boolean;
  smartBoardMode?: boolean;
  theme?: ThemePreference;
  hudIntensity?: HudIntensity;
  isOffline?: boolean;
  activeDomainLabel?: string;
}

type OrbSemanticMode =
  | 'idle'
  | 'listening'
  | 'planning'
  | 'waiting_for_approval'
  | 'thinking'
  | 'searching'
  | 'executing'
  | 'speaking'
  | 'error';

function resolveOrbMode(state: VoiceState, isOffline: boolean, assistantState?: AssistantState): OrbSemanticMode {
  if (
    isOffline ||
    assistantState === 'offline' ||
    assistantState === 'error' ||
    assistantState === 'interrupted' ||
    state === 'error' ||
    state === 'disconnected' ||
    state === 'interrupted'
  ) {
    return 'error';
  }
  if (assistantState === 'waiting_for_approval') {
    return 'waiting_for_approval';
  }
  if (assistantState === 'planning') {
    return 'planning';
  }
  if (assistantState === 'speaking' || state === 'speaking' || state === 'generating_voice') {
    return 'speaking';
  }
  if (state === 'searching') {
    return 'searching';
  }
  if (assistantState === 'executing') {
    return 'executing';
  }
  if (
    assistantState === 'processing' ||
    state === 'thinking' ||
    state === 'processing'
  ) {
    return 'thinking';
  }
  if (
    assistantState === 'listening' ||
    state === 'listening' ||
    state === 'starting' ||
    state === 'speechDetected' ||
    state === 'endpointPending'
  ) {
    return 'listening';
  }
  return 'idle';
}

// High-contrast sculpted 3D core sphere shader (deep sapphire/obsidian interior with luminous rim & subtle energy bands)
const CORE_SPHERE_VERT = /* glsl */ `
  varying vec3 vNormalDir;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  uniform float uTime;
  uniform float uAudio;
  uniform float uActivity;

  void main() {
    vLocalPos = position;
    float pulse = sin(position.y * 5.0 + uTime * 2.2) * cos(position.x * 5.0 - uTime * 1.7);
    float disp = pulse * (uAudio * 0.022 + uActivity * 0.004);
    vec3 displaced = position + normal * disp;

    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vNormalDir = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const CORE_SPHERE_FRAG = /* glsl */ `
  varying vec3 vNormalDir;
  varying vec3 vViewDir;
  varying vec3 vLocalPos;

  uniform float uTime;
  uniform float uAudio;
  uniform float uActivity;
  uniform vec3 uBaseColor;
  uniform vec3 uAccentColor;
  uniform vec3 uRimColor;

  void main() {
    vec3 N = normalize(vNormalDir);
    vec3 V = normalize(vViewDir);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = pow(1.0 - ndotv, 2.6);

    // Subtle crisp latitude energy waves inside the dark sapphire sphere
    float lat = sin(vLocalPos.y * 14.0 - uTime * (1.2 + uActivity * 1.5));
    float band = smoothstep(0.75, 0.98, lat) * 0.14;

    // Directional top-left studio shading for solid 3D readability on light & dark plain backgrounds
    vec3 keyDir = normalize(vec3(-0.55, 0.72, 0.65));
    float diffuse = clamp(dot(N, keyDir) * 0.5 + 0.5, 0.0, 1.0);

    vec3 col = mix(uBaseColor * 0.72, uBaseColor * 1.45, diffuse * 0.75);
    col += uAccentColor * band * (0.65 + uAudio * 0.9);
    col += uAccentColor * pow(ndotv, 3.0) * (0.28 + uAudio * 0.35);
    col += uRimColor * fresnel * (0.95 + uAudio * 0.65);

    gl_FragColor = vec4(col, 1.0);
  }
`;

// Razor-sharp concentric vector-like iris reticle inside the core
const IRIS_RETICLE_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const IRIS_RETICLE_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uAudio;
  uniform float uActivity;
  uniform vec3 uAccentColor;
  uniform vec3 uHighlightColor;

  float strokeRing(float r, float target, float width) {
    return smoothstep(width, width * 0.25, abs(r - target));
  }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    if (r > 0.94) discard;

    float theta = atan(p.y, p.x);
    float rotA = theta + uTime * (0.35 + uActivity * 0.85);
    float rotB = theta - uTime * (0.28 + uActivity * 0.65);

    // Central luminous pupil + crisp precision rings
    float pupil = smoothstep(0.11 + uAudio * 0.035, 0.02, r);
    float ringInner = strokeRing(r, 0.20, 0.020);
    float arcMid = strokeRing(r, 0.38, 0.018) * smoothstep(-0.1, 0.25, sin(rotA * 3.0));
    float ringMid = strokeRing(r, 0.55, 0.015);
    float arcOuter = strokeRing(r, 0.73, 0.016) * smoothstep(-0.2, 0.2, cos(rotB * 4.0));

    // Precision radial compass ticks
    float ticks = step(0.76, cos(rotB * 24.0)) * smoothstep(0.032, 0.008, abs(r - 0.64));

    // Clean 4-way cardinal hairlines
    float crossHair = smoothstep(0.013, 0.003, min(abs(p.x), abs(p.y)))
      * smoothstep(0.22, 0.30, r)
      * smoothstep(0.84, 0.68, r)
      * 0.7;

    float pattern = clamp(pupil + ringInner + arcMid + ringMid + arcOuter + ticks + crossHair, 0.0, 1.0);
    if (pattern < 0.02) discard;

    vec3 col = mix(uAccentColor, uHighlightColor, clamp(pupil + ringInner * 0.75, 0.0, 1.0));
    float alpha = pattern * (0.88 + uAudio * 0.12) * smoothstep(0.94, 0.84, r);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Crisp traveling highlight pulse along orbital ring edges
const RING_ACCENT_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_ACCENT_FRAG = /* glsl */ `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uAudio;
  uniform float uActivity;
  uniform vec3 uColor;
  uniform float uPhaseOffset;

  void main() {
    float angle = vUv.x * 6.2831853 + uPhaseOffset;
    float pulse = 0.5 + 0.5 * sin(angle * 2.0 - uTime * (1.9 + uActivity * 2.4));
    float highlight = pow(pulse, 2.0);
    float alpha = (0.55 + 0.45 * highlight) * (0.65 + uAudio * 0.35);
    gl_FragColor = vec4(uColor * (1.0 + highlight * 0.4), clamp(alpha, 0.45, 1.0));
  }
`;

function detectSoftwareWebGL(): { supported: boolean; isSoftwareGl: boolean } {
  if (typeof document === 'undefined') return { supported: false, isSoftwareGl: true };
  try {
    const probeCanvas = document.createElement('canvas');
    const gl =
      (probeCanvas.getContext('webgl2', { powerPreference: 'high-performance' }) as WebGL2RenderingContext | null) ||
      (probeCanvas.getContext('webgl', { powerPreference: 'high-performance' }) as WebGLRenderingContext | null);
    if (!gl) return { supported: false, isSoftwareGl: true };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    const isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    return { supported: true, isSoftwareGl };
  } catch {
    return { supported: false, isSoftwareGl: true };
  }
}

export const JarvisOrb: React.FC<JarvisOrbProps> = ({
  state,
  assistantState,
  onOrbClick,
  reducedMotion = false,
  smartBoardMode = false,
  theme = 'dark',
  isOffline = false,
}) => {
  const gradId = useId().replace(/:/g, '');
  const mountRef = useRef<HTMLDivElement | null>(null);
  const modeRef = useRef<OrbSemanticMode>(resolveOrbMode(state, isOffline, assistantState));
  const themeRef = useRef<ThemePreference>(theme);
  const reducedRef = useRef<boolean>(reducedMotion);

  const [webglUnavailable, setWebglUnavailable] = useState<boolean>(false);
  const [contextLost, setContextLost] = useState<boolean>(false);

  const orbMode = resolveOrbMode(state, isOffline, assistantState);

  useEffect(() => {
    modeRef.current = orbMode;
  }, [orbMode]);

  useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  useEffect(() => {
    reducedRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const { supported, isSoftwareGl } = detectSoftwareWebGL();
    if (!supported) {
      setWebglUnavailable(true);
      return;
    }

    const osReducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    const isTouchMobile =
      typeof window !== 'undefined' &&
      (window.innerWidth < 768 || navigator.hardwareConcurrency <= 4);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglUnavailable(true);
      return;
    }

    const dpr = isSoftwareGl
      ? 1
      : isTouchMobile
      ? Math.min(window.devicePixelRatio || 1, 1.5)
      : Math.min(window.devicePixelRatio || 1, 2);

    renderer.setPixelRatio(dpr);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setClearColor(0x000000, 0);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.pointerEvents = 'none';
    container.innerHTML = '';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 40);
    camera.position.set(0, 0, 4.65);

    // Studio reflection environment for crisp brushed-titanium & glass highlights
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    // 3-Point Studio Lighting Rig for clear silhouette & metallic contrast
    const hemiLight = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 1.15);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.8);
    keyLight.position.set(-3.0, 4.2, 4.5);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 2.1);
    rimLight.position.set(3.8, -2.5, -3.0);
    scene.add(rimLight);

    const coreAssembly = new THREE.Group();
    scene.add(coreAssembly);

    // 1. Solid Sculpted Core Sphere (High-contrast silhouette on both dark & light plain backgrounds)
    const coreRadius = 0.88;
    const coreGeo = new THREE.SphereGeometry(coreRadius, isTouchMobile ? 40 : 64, isTouchMobile ? 30 : 48);
    const coreMat = new THREE.ShaderMaterial({
      vertexShader: CORE_SPHERE_VERT,
      fragmentShader: CORE_SPHERE_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uAudio: { value: 0 },
        uActivity: { value: 0 },
        uBaseColor: { value: new THREE.Color('#0b1f3a') },
        uAccentColor: { value: new THREE.Color('#38bdf8') },
        uRimColor: { value: new THREE.Color('#7dd3fc') },
      },
    });
    const coreMesh = new THREE.Mesh(coreGeo, coreMat);
    coreMesh.renderOrder = 1;
    coreAssembly.add(coreMesh);

    // 2. Crisp Holographic Iris Reticle Inside an Eye-Tracking Pivot Around Sphere Center
    const irisPivot = new THREE.Group();
    coreAssembly.add(irisPivot);

    const irisGeo = new THREE.PlaneGeometry(1.24, 1.24);
    const irisMat = new THREE.ShaderMaterial({
      vertexShader: IRIS_RETICLE_VERT,
      fragmentShader: IRIS_RETICLE_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uAudio: { value: 0 },
        uActivity: { value: 0 },
        uAccentColor: { value: new THREE.Color('#38bdf8') },
        uHighlightColor: { value: new THREE.Color('#ffffff') },
      },
    });
    const irisMesh = new THREE.Mesh(irisGeo, irisMat);
    irisMesh.position.set(0, 0, coreRadius + 0.025);
    irisMesh.renderOrder = 3;
    irisPivot.add(irisMesh);

    // 3. Outer Clear Optical Dome (Specular Lens Polish Without Opaque Transmission Blur)
    const domeGeo = new THREE.SphereGeometry(0.95, isTouchMobile ? 40 : 64, isTouchMobile ? 30 : 48);
    const domeMat = new THREE.MeshPhysicalMaterial({
      color: 0xe0f2fe,
      metalness: 0.05,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.16,
      envMapIntensity: 2.2,
      depthWrite: false,
    });
    const domeMesh = new THREE.Mesh(domeGeo, domeMat);
    domeMesh.renderOrder = 4;
    coreAssembly.add(domeMesh);

    // 4. Precision Structural Equatorial Collar + Dual Intersecting Orbital Gyro Rings
    const collarGeo = new THREE.TorusGeometry(1.03, 0.012, 16, isTouchMobile ? 84 : 128);
    const collarMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.9,
      roughness: 0.22,
      envMapIntensity: 1.6,
    });
    const collarMesh = new THREE.Mesh(collarGeo, collarMat);
    collarMesh.rotation.set(Math.PI * 0.42, 0.15, 0);
    collarMesh.renderOrder = 5;
    coreAssembly.add(collarMesh);

    const gimbalGroup = new THREE.Group();
    coreAssembly.add(gimbalGroup);

    const gyroRingMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2e8f0,
      metalness: 0.88,
      roughness: 0.14,
      anisotropy: 0.75,
      clearcoat: 1.0,
      clearcoatRoughness: 0.06,
      envMapIntensity: 2.0,
    });

    const ringRadius = 1.24;
    const gyroRingGeo = new THREE.TorusGeometry(ringRadius, 0.024, 24, isTouchMobile ? 96 : 160);
    const accentBandGeo = new THREE.TorusGeometry(ringRadius, 0.009, 12, isTouchMobile ? 96 : 160);

    const ringAccentMatA = new THREE.ShaderMaterial({
      vertexShader: RING_ACCENT_VERT,
      fragmentShader: RING_ACCENT_FRAG,
      transparent: true,
      depthWrite: false,
      uniforms: {
        uTime: { value: 0 },
        uAudio: { value: 0 },
        uActivity: { value: 0 },
        uColor: { value: new THREE.Color('#38bdf8') },
        uPhaseOffset: { value: 0 },
      },
    });
    const ringAccentMatB = ringAccentMatA.clone();
    ringAccentMatB.uniforms.uPhaseOffset.value = Math.PI * 0.5;

    const ringGroupA = new THREE.Group();
    ringGroupA.rotation.set(Math.PI * 0.33, 0.2, Math.PI * 0.22);
    const gyroRingA = new THREE.Mesh(gyroRingGeo, gyroRingMat);
    const accentBandA = new THREE.Mesh(accentBandGeo, ringAccentMatA);
    accentBandA.scale.setScalar(1.016);
    gyroRingA.renderOrder = 6;
    accentBandA.renderOrder = 7;
    ringGroupA.add(gyroRingA, accentBandA);
    gimbalGroup.add(ringGroupA);

    const ringGroupB = new THREE.Group();
    ringGroupB.rotation.set(Math.PI * 0.33, -0.2, -Math.PI * 0.22);
    const gyroRingB = new THREE.Mesh(gyroRingGeo, gyroRingMat);
    const accentBandB = new THREE.Mesh(accentBandGeo, ringAccentMatB);
    accentBandB.scale.setScalar(1.016);
    gyroRingB.renderOrder = 6;
    accentBandB.renderOrder = 7;
    ringGroupB.add(gyroRingB, accentBandB);
    gimbalGroup.add(ringGroupB);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const updateSize = () => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(140, Math.round(rect.width));
      const h = Math.max(140, Math.round(rect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(container);

    let targetBodyTiltX = 0;
    let targetBodyTiltY = 0;
    let targetIrisPitch = 0;
    let targetIrisYaw = 0;
    let targetPosX = 0;
    let targetPosY = 0;
    let targetGimbalPitch = 0;
    let targetGimbalYaw = 0;
    let targetLightX = -3.0;
    let targetLightY = 4.2;

    const resetPointer = () => {
      targetBodyTiltX = 0;
      targetBodyTiltY = 0;
      targetIrisPitch = 0;
      targetIrisYaw = 0;
      targetPosX = 0;
      targetPosY = 0;
      targetGimbalPitch = 0;
      targetGimbalYaw = 0;
      targetLightX = -3.0;
      targetLightY = 4.2;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (osReducedMotion || reducedRef.current) return;
      const rect = container.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const dx = e.clientX - cx;
      const dy = e.clientY - cy;

      const spanX = Math.max(200, window.innerWidth * 0.42);
      const spanY = Math.max(170, window.innerHeight * 0.42);
      const nx = THREE.MathUtils.clamp(dx / spanX, -1, 1);
      const ny = THREE.MathUtils.clamp(dy / spanY, -1, 1);

      // Sensitive non-linear response curve so even small movements near the orb track vividly
      const rx = Math.sign(nx) * Math.pow(Math.abs(nx), 0.78);
      const ry = Math.sign(ny) * Math.pow(Math.abs(ny), 0.78);

      targetBodyTiltY = rx * 0.34;
      targetBodyTiltX = ry * 0.28;
      targetIrisYaw = rx * 0.28;
      targetIrisPitch = ry * 0.24;
      targetPosX = rx * 0.14;
      targetPosY = -ry * 0.14;
      targetGimbalYaw = rx * 0.16;
      targetGimbalPitch = ry * 0.12;
      targetLightX = -1.6 + rx * 3.0;
      targetLightY = 2.8 - ry * 2.6;
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('mouseleave', resetPointer);
    window.addEventListener('blur', resetPointer);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const _targetBase = new THREE.Color();
    const _targetAccent = new THREE.Color();
    const _targetRim = new THREE.Color();
    const _targetHighlight = new THREE.Color();
    const _targetRingTint = new THREE.Color();

    let smoothedAudio = 0;
    let smoothedActivity = 0;
    let smoothedScale = 1.0;
    let simTime = 0;
    let lastNow = performance.now();
    let frameId = 0;
    let isDisposed = false;

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (isDisposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const stepAndRender = (now: number) => {
      if (isDisposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      const mode = modeRef.current;
      const isLight = themeRef.current === 'light';
      const isStatic = osReducedMotion || reducedRef.current;

      const rawAmp =
        mode === 'listening' || mode === 'speaking' ? audioAnalyzer.getAmplitude() : 0;
      const targetActivity =
        mode === 'executing'
          ? 1.0
          : mode === 'planning'
          ? 0.92
          : mode === 'thinking'
          ? 0.95
          : mode === 'searching'
          ? 0.88
          : mode === 'waiting_for_approval'
          ? 0.64
          : mode === 'speaking'
          ? 0.72
          : mode === 'listening'
          ? 0.58
          : mode === 'error'
          ? 0.25
          : 0.14;

      smoothedAudio = THREE.MathUtils.damp(smoothedAudio, rawAmp, 12, dt);
      smoothedActivity = THREE.MathUtils.damp(smoothedActivity, targetActivity, 5.5, dt);

      const speedMult =
        mode === 'executing'
          ? 2.35
          : mode === 'planning'
          ? 1.95
          : mode === 'thinking'
          ? 2.1
          : mode === 'searching'
          ? 1.85
          : mode === 'waiting_for_approval'
          ? 0.95
          : mode === 'speaking'
          ? 1.45 + smoothedAudio * 1.05
          : mode === 'listening'
          ? 1.3 + smoothedAudio * 0.85
          : mode === 'error'
          ? 0.55
          : 0.7;

      if (!isStatic) {
        simTime += dt * (0.68 + smoothedActivity * 0.62);
      }

      if (mode === 'error') {
        _targetBase.set('#451a03');
        _targetAccent.set('#f59e0b');
        _targetRim.set('#fbbf24');
        _targetHighlight.set('#fef3c7');
        _targetRingTint.set(isLight ? '#78350f' : '#fde68a');
      } else if (mode === 'waiting_for_approval') {
        _targetBase.set('#422006');
        _targetAccent.set('#f59e0b');
        _targetRim.set('#fcd34d');
        _targetHighlight.set('#fef9c3');
        _targetRingTint.set(isLight ? '#92400e' : '#fde047');
      } else if (mode === 'planning') {
        _targetBase.set('#2e1065');
        _targetAccent.set('#a855f7');
        _targetRim.set('#c084fc');
        _targetHighlight.set('#faf5ff');
        _targetRingTint.set(isLight ? '#4c1d95' : '#e9d5ff');
      } else if (mode === 'listening') {
        _targetBase.set('#083344');
        _targetAccent.set('#22d3ee');
        _targetRim.set('#34d399');
        _targetHighlight.set('#ecfeff');
        _targetRingTint.set(isLight ? '#1e293b' : '#e2e8f0');
      } else if (mode === 'searching') {
        _targetBase.set('#1e1b4b');
        _targetAccent.set('#818cf8');
        _targetRim.set('#a5b4fc');
        _targetHighlight.set('#eef2ff');
        _targetRingTint.set(isLight ? '#1e293b' : '#e0e7ff');
      } else if (mode === 'executing') {
        _targetBase.set('#022c22');
        _targetAccent.set('#10b981');
        _targetRim.set('#34d399');
        _targetHighlight.set('#ecfdf5');
        _targetRingTint.set(isLight ? '#064e3b' : '#d1fae5');
      } else if (mode === 'thinking') {
        _targetBase.set('#172554');
        _targetAccent.set('#60a5fa');
        _targetRim.set('#93c5fd');
        _targetHighlight.set('#ffffff');
        _targetRingTint.set(isLight ? '#1e293b' : '#e0e7ff');
      } else if (mode === 'speaking') {
        _targetBase.set('#0c2d48');
        _targetAccent.set('#38bdf8');
        _targetRim.set('#7dd3fc');
        _targetHighlight.set('#ffffff');
        _targetRingTint.set(isLight ? '#0f172a' : '#f1f5f9');
      } else {
        _targetBase.set('#0b1f3a');
        _targetAccent.set('#38bdf8');
        _targetRim.set('#7dd3fc');
        _targetHighlight.set('#ffffff');
        _targetRingTint.set(isLight ? '#334155' : '#cbd5e1');
      }

      const colorLerp = 1 - Math.exp(-5.0 * dt);
      coreMat.uniforms.uBaseColor.value.lerp(_targetBase, colorLerp);
      coreMat.uniforms.uAccentColor.value.lerp(_targetAccent, colorLerp);
      coreMat.uniforms.uRimColor.value.lerp(_targetRim, colorLerp);

      irisMat.uniforms.uAccentColor.value.lerp(_targetAccent, colorLerp);
      irisMat.uniforms.uHighlightColor.value.lerp(_targetHighlight, colorLerp);

      ringAccentMatA.uniforms.uColor.value.lerp(_targetAccent, colorLerp);
      ringAccentMatB.uniforms.uColor.value.lerp(_targetAccent, colorLerp);
      gyroRingMat.color.lerp(_targetRingTint, colorLerp);
      rimLight.color.lerp(_targetAccent, colorLerp);

      coreMat.uniforms.uTime.value = simTime;
      coreMat.uniforms.uAudio.value = smoothedAudio;
      coreMat.uniforms.uActivity.value = smoothedActivity;

      irisMat.uniforms.uTime.value = simTime;
      irisMat.uniforms.uAudio.value = smoothedAudio;
      irisMat.uniforms.uActivity.value = smoothedActivity;

      ringAccentMatA.uniforms.uTime.value = simTime;
      ringAccentMatA.uniforms.uAudio.value = smoothedAudio;
      ringAccentMatA.uniforms.uActivity.value = smoothedActivity;

      ringAccentMatB.uniforms.uTime.value = simTime;
      ringAccentMatB.uniforms.uAudio.value = smoothedAudio;
      ringAccentMatB.uniforms.uActivity.value = smoothedActivity;

      const breath = isStatic ? 0 : Math.sin(simTime * 1.25) * 0.012;
      const targetScale =
        1.0 +
        breath +
        (mode === 'speaking' ? smoothedAudio * 0.065 : mode === 'listening' ? smoothedAudio * 0.04 : 0);
      smoothedScale = THREE.MathUtils.damp(smoothedScale, targetScale, 10, dt);
      coreAssembly.scale.setScalar(smoothedScale);

      // Crisp, multi-depth 3D cursor tracking (position pull + body look-at + iris eye lock + ring parallax)
      coreAssembly.position.x = THREE.MathUtils.damp(coreAssembly.position.x, targetPosX, 9, dt);
      coreAssembly.position.y = THREE.MathUtils.damp(coreAssembly.position.y, targetPosY, 9, dt);
      coreAssembly.rotation.x = THREE.MathUtils.damp(coreAssembly.rotation.x, targetBodyTiltX, 11, dt);
      coreAssembly.rotation.y = THREE.MathUtils.damp(coreAssembly.rotation.y, targetBodyTiltY, 11, dt);

      irisPivot.rotation.x = THREE.MathUtils.damp(irisPivot.rotation.x, targetIrisPitch, 14, dt);
      irisPivot.rotation.y = THREE.MathUtils.damp(irisPivot.rotation.y, targetIrisYaw, 14, dt);

      keyLight.position.x = THREE.MathUtils.damp(keyLight.position.x, targetLightX, 8, dt);
      keyLight.position.y = THREE.MathUtils.damp(keyLight.position.y, targetLightY, 8, dt);

      const gimbalBaseYaw = isStatic ? 0 : Math.sin(simTime * 0.4) * 0.12;
      gimbalGroup.rotation.x = THREE.MathUtils.damp(gimbalGroup.rotation.x, targetGimbalPitch, 7.5, dt);
      gimbalGroup.rotation.y = THREE.MathUtils.damp(
        gimbalGroup.rotation.y,
        gimbalBaseYaw + targetGimbalYaw,
        7.5,
        dt
      );

      if (!isStatic) {
        coreMesh.rotation.y += dt * 0.2 * speedMult;
        collarMesh.rotation.z += dt * 0.16 * speedMult;
        ringGroupA.rotation.z += dt * 0.18 * speedMult;
        ringGroupB.rotation.z -= dt * 0.18 * speedMult;
      }

      renderer.render(scene, camera);

      if (!isStatic) {
        if (isSoftwareGl) {
          afterDraw(() => stepAndRender(performance.now()));
        } else {
          frameId = requestAnimationFrame(stepAndRender);
        }
      }
    };

    if (osReducedMotion || reducedMotion) {
      stepAndRender(performance.now());
    } else {
      frameId = requestAnimationFrame(stepAndRender);
    }

    return () => {
      isDisposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('mouseleave', resetPointer);
      window.removeEventListener('blur', resetPointer);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);

      coreGeo.dispose();
      coreMat.dispose();
      irisGeo.dispose();
      irisMat.dispose();
      domeGeo.dispose();
      domeMat.dispose();
      collarGeo.dispose();
      collarMat.dispose();
      gyroRingGeo.dispose();
      gyroRingMat.dispose();
      accentBandGeo.dispose();
      ringAccentMatA.dispose();
      ringAccentMatB.dispose();
      envTarget.dispose();
      renderer.dispose();
    };
  }, [reducedMotion]);

  const ariaActionLabel =
    orbMode === 'listening'
      ? 'Stop listening and transcribe voice'
      : orbMode === 'waiting_for_approval'
      ? 'Action waiting for your confirmation'
      : orbMode === 'speaking' || orbMode === 'thinking' || orbMode === 'planning' || orbMode === 'searching' || orbMode === 'executing'
      ? 'Stop active assistant response'
      : 'Activate J.A.R.V.I.S. voice input';

  const orbSizeClass = smartBoardMode
    ? 'w-[clamp(250px,40vmin,420px)] h-[clamp(250px,40vmin,420px)]'
    : 'w-[clamp(220px,36vmin,360px)] h-[clamp(220px,36vmin,360px)]';

  const showFallback = webglUnavailable || contextLost;

  const fallbackStroke =
    orbMode === 'error' || orbMode === 'waiting_for_approval'
      ? '#f59e0b'
      : orbMode === 'planning'
      ? '#a855f7'
      : orbMode === 'listening'
      ? '#22d3ee'
      : orbMode === 'searching'
      ? '#818cf8'
      : orbMode === 'executing'
      ? '#10b981'
      : orbMode === 'thinking'
      ? '#60a5fa'
      : '#38bdf8';

  return (
    <div className="relative flex items-center justify-center select-none bg-transparent">
      <button
        type="button"
        onClick={onOrbClick}
        aria-label={ariaActionLabel}
        className={`group relative ${orbSizeClass} bg-transparent border-0 rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-transform duration-200 active:scale-[0.985]`}
      >
        {!showFallback && (
          <div
            ref={mountRef}
            className="w-full h-full pointer-events-none bg-transparent"
            aria-hidden="true"
          />
        )}

        {showFallback && (
          <div className="w-full h-full flex items-center justify-center p-2" aria-hidden="true">
            <svg viewBox="0 0 260 260" className="w-full h-full">
              <defs>
                <radialGradient id={`core-${gradId}`} cx="40%" cy="35%" r="65%">
                  <stop offset="0%" stopColor={orbMode === 'error' ? '#92400e' : '#1e3a5f'} />
                  <stop offset="65%" stopColor={orbMode === 'error' ? '#451a03' : '#0b1f3a'} />
                  <stop offset="100%" stopColor={orbMode === 'error' ? '#271002' : '#071326'} />
                </radialGradient>
              </defs>
              <ellipse
                cx="130"
                cy="130"
                rx="116"
                ry="42"
                transform="rotate(32 130 130)"
                fill="none"
                stroke={theme === 'dark' ? '#cbd5e1' : '#334155'}
                strokeWidth="3.2"
              />
              <ellipse
                cx="130"
                cy="130"
                rx="116"
                ry="42"
                transform="rotate(-32 130 130)"
                fill="none"
                stroke={fallbackStroke}
                strokeWidth="2.8"
              />
              <circle
                cx="130"
                cy="130"
                r="76"
                fill={`url(#core-${gradId})`}
                stroke={fallbackStroke}
                strokeWidth="2.2"
              />
              <circle cx="130" cy="130" r="54" fill="none" stroke={fallbackStroke} strokeOpacity="0.65" strokeWidth="1.5" />
              <circle cx="130" cy="130" r="34" fill="none" stroke="#ffffff" strokeOpacity="0.7" strokeWidth="1.4" strokeDasharray="16 8" />
              <circle cx="130" cy="130" r="14" fill="none" stroke="#ffffff" strokeWidth="2" />
              <circle cx="130" cy="130" r="5" fill="#ffffff" />
            </svg>
          </div>
        )}
      </button>
    </div>
  );
};
