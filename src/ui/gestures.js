// Fingers, mouse and keys on the stage. A finger that starts on a piece moves the
// piece; one that starts beside it scrolls the page up and down or turns the globe
// sideways. Two fingers zoom and turn.
export function listen(canvas, stage, director, { onTap, onHover }) {
  const at = (e) => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const fingers = new Map();
  let doing = null, start = null, pinch = null;

  canvas.addEventListener('touchstart', (e) => {
    const t = e.touches[0], r = canvas.getBoundingClientRect();
    if (e.touches.length > 1 || director.pick(t.clientX - r.left, t.clientY - r.top) !== null) e.preventDefault(); // ours: don't scroll
  }, { passive: false });

  canvas.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const [x, y] = at(e);
    fingers.set(e.pointerId, [x, y]);
    canvas.setPointerCapture(e.pointerId);
    onHover(null);
    if (fingers.size === 2) {
      director.release(); director.letGo(); doing = 'pinch';
      const [p, q] = [...fingers.values()], c = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      pinch = { d: Math.hypot(p[0] - q[0], p[1] - q[1]), a: Math.atan2(q[1] - p[1], q[0] - p[0]), slot: director.pick(...c) };
      return;
    }
    if (fingers.size > 2) return;
    start = { x, y, t: performance.now(), moved: false };
    const slot = director.pick(x, y);
    if (slot !== null) { doing = 'piece'; director.grab(slot, x, y); canvas.classList.add('holding'); } else if (director.mode !== 'table' && director.mode !== 'fill') { doing = 'world'; director.hold(x, y); canvas.classList.add('holding'); } else doing = 'nothing';
  });

  canvas.addEventListener('pointermove', (e) => {
    const [x, y] = at(e);
    if (!fingers.has(e.pointerId)) { onHover([x, y]); return; }
    fingers.set(e.pointerId, [x, y]);
    if (doing === 'pinch' && fingers.size === 2) {
      const [p, q] = [...fingers.values()], d = Math.hypot(p[0] - q[0], p[1] - q[1]), a = Math.atan2(q[1] - p[1], q[0] - p[0]);
      director.zoom(pinch.d / Math.max(20, d), (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
      if (pinch.slot !== null) director.rotate(pinch.slot, pinch.a - a);
      pinch.d = d; pinch.a = a;
      return;
    }
    if (start && Math.hypot(x - start.x, y - start.y) > 5) start.moved = true;
    if (!start?.moved) return;
    if (doing === 'piece') director.drag(x, y); else if (doing === 'world') director.spin(x, y);
  });

  const end = (e) => {
    if (!fingers.delete(e.pointerId)) return;
    canvas.classList.remove('holding');
    const tap = start && !start.moved && doing !== 'pinch' && e.type === 'pointerup' && performance.now() - start.t < 600;
    if (doing === 'piece') director.release(); else if (doing === 'world') director.letGo();
    if (tap) onTap(start.x, start.y);
    if (!fingers.size) { doing = null; start = null; pinch = null; }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => onHover(null));
  // The wheel belongs to the page. With Ctrl (or a pinch on a trackpad) it zooms.
  canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); director.zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.05 : 0.0085)), ...at(e)); }, { passive: false });

  canvas.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const slot = e.shiftKey ? 1 - director.guest : director.guest;
    const move = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
    if (move) { director.nudge(slot, ...move); } else if (e.key === '+' || e.key === '=') director.zoomTo(0.8); else if (e.key === '-') director.zoomTo(1.25);
    else if (e.key === '[' || e.key === ',') director.rotate(slot, 0.09); else if (e.key === ']' || e.key === '.') director.rotate(slot, -0.09); else if (e.key === '0' || e.key === 'Escape') director.reset(); else return;
    e.preventDefault();
  });
}
