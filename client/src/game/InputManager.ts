import { Direction } from "shared";

export type InputAction = Direction | "confirm" | "skip" | "inventory";
export type ActionCallback = (action: InputAction) => void;

/**
 * Interface for input providers. Implement this to create alternative
 * input schemes (gamepad, click-to-move, custom keybinds, etc.)
 */
export interface InputProvider {
  /** Register the callback that should be called when the player acts. */
  onAction(callback: ActionCallback): void;
  /** Block input (e.g. during animation). */
  disable(): void;
  /** Re-enable input. */
  enable(): void;
  /** Clean up event listeners. */
  destroy(): void;
}

/**
 * Default keyboard input: arrow keys / WASD to move, Space to wait.
 */
export class KeyboardInputProvider implements InputProvider {
  private callback: ActionCallback | null = null;
  private handleKeyDown: (e: KeyboardEvent) => void;
  private enabled = true;

  constructor() {
    this.handleKeyDown = (e: KeyboardEvent) => {
      if (!this.enabled) return;
      const action = this.mapKey(e.key);
      if (action && this.callback) {
        e.preventDefault();
        this.callback(action);
      }
    };
    window.addEventListener("keydown", this.handleKeyDown);
  }

  onAction(callback: ActionCallback): void {
    this.callback = callback;
  }

  disable(): void {
    this.enabled = false;
  }

  enable(): void {
    this.enabled = true;
  }

  destroy(): void {
    window.removeEventListener("keydown", this.handleKeyDown);
    this.callback = null;
  }

  private mapKey(key: string): InputAction | null {
    switch (key) {
      case "ArrowUp":
      case "w":
      case "W":
        return Direction.Up;
      case "ArrowDown":
      case "s":
      case "S":
        return Direction.Down;
      case "ArrowLeft":
      case "a":
      case "A":
        return Direction.Left;
      case "ArrowRight":
      case "d":
      case "D":
        return Direction.Right;
      case " ":
        return "confirm";
      case ".":
        return "skip";
      case "i":
      case "I":
        return "inventory";
      default:
        return null;
    }
  }
}
