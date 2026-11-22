// Full-screen confetti burst for friend-award celebrations (shell and HUD).

const DEFAULT_COLORS = ['#ffd24a', '#ffffff', '#e8a84a', '#6ec4ff', '#ff6b9d'];

export function burstCustomAwardConfetti(
  parent: HTMLElement,
  motion: boolean,
  count = 48,
): void {
  if (!motion) return;
  const layer = document.createElement('div');
  layer.className = 'custom-award-confetti';
  layer.setAttribute('aria-hidden', 'true');
  for (let index = 0; index < count; index++) {
    const bit = document.createElement('i');
    bit.style.left = `${Math.random() * 100}%`;
    bit.style.background = DEFAULT_COLORS[index % DEFAULT_COLORS.length];
    bit.style.animationDelay = `${Math.random() * 0.65}s`;
    bit.style.animationDuration = `${1.35 + Math.random() * 1.25}s`;
    bit.style.transform = `rotate(${Math.random() * 360}deg)`;
    layer.appendChild(bit);
  }
  parent.appendChild(layer);
  window.setTimeout(() => layer.remove(), 3200);
}