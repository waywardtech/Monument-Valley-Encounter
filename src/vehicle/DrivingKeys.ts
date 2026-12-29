import type { InputState } from './Roadster';

const driving = new Set(['KeyW', 'KeyS', 'KeyA', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space']);

// Radio tuning is continuous. Camera, map and other toggles are single presses.
export function allowRepeat(code: string): boolean {
  return code === 'KeyR' || code === 'KeyT';
}

export class DrivingKeys implements InputState {
  private held = new Set<string>();

  update(code: string, down: boolean, repeat = false): boolean {
    if (!driving.has(code)) return false;
    if (!down) this.held.delete(code);
    else if (!repeat) this.held.add(code);
    return true;
  }

  clear(): void { this.held.clear(); }

  // Gamepad polling may modify its copy without changing which keys are held.
  snapshot(): InputState {
    const { forward, backward, left, right, handbrake } = this;
    return { forward, backward, left, right, handbrake, analogSteer: 0 };
  }

  get forward() { return this.held.has('KeyW') || this.held.has('ArrowUp'); }
  get backward() { return this.held.has('KeyS') || this.held.has('ArrowDown'); }
  get left() { return this.held.has('KeyA') || this.held.has('ArrowLeft'); }
  get right() { return this.held.has('KeyD') || this.held.has('ArrowRight'); }
  get handbrake() { return this.held.has('Space'); }
}
