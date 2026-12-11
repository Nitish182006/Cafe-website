(() => {
  const container = document.querySelector("[data-liquid-chrome]");
  const canvas = container?.querySelector("canvas");

  if (!container || !canvas) return;

  const interactionSurface = container.parentElement || container;
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: "low-power",
  });

  if (!gl) return;

  const vertexSource = `#version 300 es
    const vec2 points[3] = vec2[3](
      vec2(-1.0, -1.0),
      vec2(3.0, -1.0),
      vec2(-1.0, 3.0)
    );
    void main() {
      gl_Position = vec4(points[gl_VertexID], 0.0, 1.0);
    }
  `;

  const fragmentSource = `#version 300 es
    precision highp float;
    uniform vec2 uResolution;
    uniform vec2 uPointer;
    uniform vec2 uClick;
    uniform float uTime;
    uniform float uPointerActive;
    uniform float uClickTime;
    out vec4 outColor;

    void main() {
      vec2 uv = gl_FragCoord.xy / uResolution;
      float aspect = uResolution.x / uResolution.y;
      vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
      float time = uTime * 0.38;

      float pointerDistance = length((uv - uPointer) * vec2(aspect, 1.0));
      float pointerWake = exp(-pointerDistance * 5.0) * uPointerActive;
      float rippleAge = max(uTime - uClickTime, 0.0);
      float clickDistance = length((uv - uClick) * vec2(aspect, 1.0));
      float clickRipple = exp(-rippleAge * 1.4) *
        sin(clickDistance * 36.0 - rippleAge * 8.0) *
        exp(-clickDistance * 3.2);

      float warp = sin(p.y * 5.0 + time) * 0.23
        + sin(p.x * 4.1 - time * 0.8) * 0.16
        + pointerWake * sin(pointerDistance * 34.0 - time * 3.0) * 0.12
        + clickRipple * 0.07;
      float folds = p.x * 3.3 + p.y * 1.8
        + sin(p.y * 6.0 - time) * 0.2
        + sin(p.x * 4.5 + p.y * 2.0 + time * 0.5) * 0.14;
      float reflection = 0.5 + 0.5 * cos(folds * 7.0 + warp * 5.0);
      reflection = smoothstep(0.12, 0.88, reflection);

      vec3 shadow = vec3(0.22, 0.23, 0.23);
      vec3 silver = vec3(0.96, 0.94, 0.89);
      vec3 warmLight = vec3(0.78, 0.68, 0.55);
      float glint = pow(max(0.0, cos(folds * 5.0 - warp * 8.0)), 18.0);
      vec3 color = mix(shadow, silver, reflection);
      color = mix(color, warmLight, smoothstep(0.82, 1.0, reflection) * 0.55);
      color += glint * 0.16;

      outColor = vec4(color, 1.0);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    if (!shader) return null;

    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error("Liquid chrome shader failed to compile:", gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }

    return shader;
  }

  const vertexShader = compileShader(gl.VERTEX_SHADER, vertexSource);
  const fragmentShader = compileShader(gl.FRAGMENT_SHADER, fragmentSource);

  if (!vertexShader || !fragmentShader) return;

  const program = gl.createProgram();
  if (!program) return;

  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  gl.deleteShader(vertexShader);
  gl.deleteShader(fragmentShader);

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error("Liquid chrome shader failed to link:", gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return;
  }

  const uniforms = {
    resolution: gl.getUniformLocation(program, "uResolution"),
    pointer: gl.getUniformLocation(program, "uPointer"),
    click: gl.getUniformLocation(program, "uClick"),
    time: gl.getUniformLocation(program, "uTime"),
    pointerActive: gl.getUniformLocation(program, "uPointerActive"),
    clickTime: gl.getUniformLocation(program, "uClickTime"),
  };
  const vertexArray = gl.createVertexArray();

  if (!vertexArray) {
    gl.deleteProgram(program);
    return;
  }

  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const pointer = { x: 0.5, y: 0.5, active: 0 };
  const click = { x: 0.5, y: 0.5, time: -10 };
  let width = 0;
  let height = 0;
  let elapsed = 0;
  let previousFrame = 0;
  let frameId = 0;
  let visible = true;
  let pageVisible = document.visibilityState !== "hidden";

  function draw() {
    if (!width || !height) return;

    gl.useProgram(program);
    gl.bindVertexArray(vertexArray);
    gl.uniform2f(uniforms.resolution, width, height);
    gl.uniform2f(uniforms.pointer, pointer.x, pointer.y);
    gl.uniform2f(uniforms.click, click.x, click.y);
    gl.uniform1f(uniforms.time, elapsed);
    gl.uniform1f(uniforms.pointerActive, reducedMotion.matches ? 0 : pointer.active);
    gl.uniform1f(uniforms.clickTime, click.time);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function resize() {
    const bounds = container.getBoundingClientRect();
    const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
    const pixelLimit = 1_500_000;
    const scale = Math.min(ratio, Math.sqrt(pixelLimit / Math.max(bounds.width * bounds.height, 1)));

    width = Math.max(1, Math.round(bounds.width * scale));
    height = Math.max(1, Math.round(bounds.height * scale));
    canvas.width = width;
    canvas.height = height;
    gl.viewport(0, 0, width, height);
    draw();
  }

  function animate(timestamp) {
    frameId = 0;
    if (!visible || !pageVisible) return;

    if (previousFrame && !reducedMotion.matches) {
      elapsed += Math.min((timestamp - previousFrame) / 1000, 0.05);
    }
    previousFrame = timestamp;
    draw();

    if (!reducedMotion.matches) {
      frameId = window.requestAnimationFrame(animate);
    }
  }

  function wake() {
    if (!visible || !pageVisible) return;
    if (reducedMotion.matches) {
      draw();
    } else if (!frameId) {
      frameId = window.requestAnimationFrame(animate);
    }
  }

  function updatePointer(event) {
    const bounds = interactionSurface.getBoundingClientRect();
    pointer.x = Math.min(Math.max((event.clientX - bounds.left) / bounds.width, 0), 1);
    pointer.y = 1 - Math.min(Math.max((event.clientY - bounds.top) / bounds.height, 0), 1);
    pointer.active = 1;
    wake();
  }

  function ripple(event) {
    if (reducedMotion.matches) return;
    updatePointer(event);
    click.x = pointer.x;
    click.y = pointer.y;
    click.time = elapsed;
  }

  function onVisibilityChange() {
    pageVisible = document.visibilityState !== "hidden";
    previousFrame = 0;
    wake();
  }

  const resizeObserver = new ResizeObserver(resize);
  const intersectionObserver = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    previousFrame = 0;
    wake();
  });

  gl.clearColor(0.9, 0.88, 0.83, 1);
  resizeObserver.observe(container);
  intersectionObserver.observe(container);
  interactionSurface.addEventListener("pointermove", updatePointer, { passive: true });
  interactionSurface.addEventListener("pointerdown", ripple, { passive: true });
  interactionSurface.addEventListener("pointerleave", () => {
    pointer.active = 0;
  });
  document.addEventListener("visibilitychange", onVisibilityChange);
  reducedMotion.addEventListener("change", wake);
  container.classList.add("is-ready");
  resize();
  wake();
})();
