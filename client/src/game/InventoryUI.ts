import { Container, Graphics, Text } from "pixi.js";
import type { Player } from "./Entity.js";
import type { GearSlot, Item } from "./Inventory.js";

const PANEL_WIDTH = 360;
const PANEL_HEIGHT = 320;
const SLOT_HEIGHT = 28;
const PADDING = 12;
const FONT = "monospace";

type InventoryCallback = () => void;

export class InventoryUI {
  readonly container: Container;
  private player: Player;
  private onChange: InventoryCallback;
  /** Called when gear is equipped/unequipped (turn-consuming action). */
  onGearChange: InventoryCallback;
  private visible = false;

  /** Currently selected index in the combined list (equipped slots + backpack). */
  private selectedIndex = 0;

  /** When true, equip/unequip actions are blocked (player already acted this turn). */
  gearLocked = false;

  /** Tracks whether any gear was changed while the inventory was open. */
  private gearDirty = false;

  /** Keyboard handler reference for cleanup. */
  private keyHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(player: Player, onChange: InventoryCallback, onGearChange: InventoryCallback) {
    this.player = player;
    this.onChange = onChange;
    this.onGearChange = onGearChange;
    this.container = new Container();
    this.container.visible = false;
  }

  get isOpen(): boolean {
    return this.visible;
  }

  toggle(): void {
    if (this.visible) {
      this.hide();
    } else {
      this.show();
    }
  }

  show(): void {
    this.visible = true;
    this.selectedIndex = 0;
    this.gearDirty = false;
    this.container.visible = true;
    this.rebuild();
    this.bindKeys();
  }

  /** Position the panel centered within the given world dimensions. */
  centerIn(worldWidth: number, worldHeight: number): void {
    this.container.position.set(
      (worldWidth - PANEL_WIDTH) / 2,
      (worldHeight - PANEL_HEIGHT) / 2,
    );
  }

  hide(): void {
    this.visible = false;
    this.container.visible = false;
    this.unbindKeys();
    if (this.gearDirty) {
      this.gearDirty = false;
      this.onGearChange();
    }
  }

  /** Set the player reference (e.g. after level transition). */
  setPlayer(player: Player): void {
    this.player = player;
  }

  private bindKeys(): void {
    this.unbindKeys();
    this.keyHandler = (e: KeyboardEvent) => this.handleKey(e);
    window.addEventListener("keydown", this.keyHandler);
  }

  private unbindKeys(): void {
    if (this.keyHandler) {
      window.removeEventListener("keydown", this.keyHandler);
      this.keyHandler = null;
    }
  }

  private handleKey(e: KeyboardEvent): void {
    const totalItems = this.getTotalCount();

    switch (e.key) {
      case "ArrowUp":
      case "w":
      case "W":
        e.preventDefault();
        this.selectedIndex = (this.selectedIndex - 1 + totalItems) % totalItems;
        this.rebuild();
        break;
      case "ArrowDown":
      case "s":
      case "S":
        e.preventDefault();
        this.selectedIndex = (this.selectedIndex + 1) % totalItems;
        this.rebuild();
        break;
      case " ":
      case "Enter":
        e.preventDefault();
        this.activateSelected();
        break;
      case "i":
      case "I":
      case "Escape":
        e.preventDefault();
        this.hide();
        break;
    }
  }

  private getTotalCount(): number {
    return 3 + this.player.inventory.backpack.length; // 3 equipped slots + backpack
  }

  private activateSelected(): void {
    const inv = this.player.inventory;
    const idx = this.selectedIndex;

    if (idx < 3) {
      // Equipped slot — unequip (gear change, costs turn on close)
      if (this.gearLocked) return;
      const slots: GearSlot[] = ["weapon", "shield", "armor"];
      const slot = slots[idx];
      if (inv.equipped[slot]) {
        inv.unequip(slot);
        this.player.recomputeStats();
        this.gearDirty = true;
        this.onChange();
        this.rebuild();
      }
    } else {
      // Backpack item
      const bpIdx = idx - 3;
      const item = inv.backpack[bpIdx];
      if (!item) return;

      if (item.quickUse) {
        // Free action — use without consuming turn
        this.useConsumable(item);
        this.rebuild();
      } else if (item.type === "consumable") {
        // Non-quick consumable — counts as gear change
        if (this.gearLocked) return;
        this.useConsumable(item);
        this.gearDirty = true;
        this.rebuild();
      } else {
        // Gear equip — stays open, costs turn on close
        if (this.gearLocked) return;
        inv.equip(item);
        this.player.recomputeStats();
        this.gearDirty = true;
        this.onChange();
        this.rebuild();
      }
    }
  }

  private useConsumable(item: Item): void {
    const inv = this.player.inventory;
    if (!inv.useConsumable(item)) return;

    if (item.hooks?.onUse) {
      item.hooks.onUse({ owner: this.player, room: null!, entities: [], combat: null! });
    }
    this.onChange();
  }

  /** Rebuild the entire UI from current inventory state. */
  private rebuild(): void {
    this.container.removeChildren();

    const inv = this.player.inventory;

    // Background panel
    const bg = new Graphics();
    bg.roundRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT, 6).fill({ color: 0x111118, alpha: 0.95 });
    bg.roundRect(0, 0, PANEL_WIDTH, PANEL_HEIGHT, 6).stroke({ width: 2, color: 0x555566 });
    this.container.addChild(bg);

    let y = PADDING;

    // Title
    const title = new Text({ text: "INVENTORY", style: { fill: 0xdddddd, fontSize: 14, fontFamily: FONT, fontWeight: "bold" } });
    title.position.set(PADDING, y);
    this.container.addChild(title);
    y += 24;

    // Equipped section header
    const eqHeader = new Text({ text: "Equipped", style: { fill: 0xaaaaaa, fontSize: 11, fontFamily: FONT } });
    eqHeader.position.set(PADDING, y);
    this.container.addChild(eqHeader);
    y += 18;

    const slots: { slot: GearSlot; label: string }[] = [
      { slot: "weapon", label: "Weapon" },
      { slot: "shield", label: "Shield" },
      { slot: "armor", label: "Armor" },
    ];

    for (let i = 0; i < slots.length; i++) {
      const { slot, label } = slots[i];
      const item = inv.equipped[slot];
      const selected = this.selectedIndex === i;
      const locked = this.gearLocked && item != null;
      const color = locked ? 0x555555 : item ? 0xeeeeff : 0x666677;
      const suffix = locked ? " (locked)" : "";
      this.drawRow(y, i, selected, `[${label}]`, item ? `${item.name} ${this.statSummary(item)}${suffix}` : "(empty)", color);
      y += SLOT_HEIGHT;
    }

    // Backpack section header
    y += 6;
    const bpHeader = new Text({ text: "Backpack", style: { fill: 0xaaaaaa, fontSize: 11, fontFamily: FONT } });
    bpHeader.position.set(PADDING, y);
    this.container.addChild(bpHeader);
    y += 18;

    if (inv.backpack.length === 0) {
      const empty = new Text({ text: "(empty)", style: { fill: 0x555555, fontSize: 11, fontFamily: FONT } });
      empty.position.set(PADDING + 8, y);
      this.container.addChild(empty);
    } else {
      for (let i = 0; i < inv.backpack.length; i++) {
        const item = inv.backpack[i];
        const listIdx = 3 + i;
        const selected = this.selectedIndex === listIdx;
        const isLocked = this.gearLocked && !item.quickUse;
        const actionHint = item.quickUse ? "[Use]" : isLocked ? "[Locked]" : item.type === "consumable" ? "[Use]" : "[Equip]";
        const color = isLocked ? 0x555555 : this.itemColor(item);
        this.drawRow(y, listIdx, selected, actionHint, `${item.name} ${this.statSummary(item)}`, color);
        y += SLOT_HEIGHT;
      }
    }

    // Controls hint
    const hint = new Text({ text: "Up/Down: navigate   Space: equip/use   I/Esc: close", style: { fill: 0x666677, fontSize: 9, fontFamily: FONT } });
    hint.position.set(PADDING, PANEL_HEIGHT - 18);
    this.container.addChild(hint);
  }

  private drawRow(y: number, _index: number, selected: boolean, prefix: string, text: string, color: number): void {
    if (selected) {
      const highlight = new Graphics();
      highlight.rect(PADDING - 2, y - 1, PANEL_WIDTH - PADDING * 2 + 4, SLOT_HEIGHT - 2).fill({ color: 0x334455, alpha: 0.7 });
      this.container.addChild(highlight);
    }

    const marker = selected ? "> " : "  ";
    const row = new Text({
      text: `${marker}${prefix} ${text}`,
      style: { fill: color, fontSize: 11, fontFamily: FONT },
    });
    row.position.set(PADDING, y + 3);
    this.container.addChild(row);
  }

  private statSummary(item: Item): string {
    const parts: string[] = [];

    // Collect flat modifiers by stat for display
    const flatBystat = new Map<string, number>();
    for (const mod of item.modifiers) {
      if (mod.phase === "flat") {
        flatBystat.set(mod.stat, (flatBystat.get(mod.stat) ?? 0) + mod.value);
      }
    }

    const acc = flatBystat.get("accuracy");
    const dmg = flatBystat.get("damage");
    const blkAcc = flatBystat.get("blockAccuracy");
    const blkStr = flatBystat.get("blockStrength");
    const hp = flatBystat.get("maxHp");

    if (acc) parts.push(`acc:${acc}`);
    if (dmg) parts.push(`dmg:${dmg}`);
    if (blkAcc) parts.push(`blk:${blkAcc}/${blkStr ?? 0}`);
    if (hp) parts.push(`+${hp}hp`);
    if (item.movePenalty) parts.push(`-${item.movePenalty}mv`);
    if (item.hands === 2) parts.push("2H");

    // Show multiply modifiers
    for (const mod of item.modifiers) {
      if (mod.phase === "multiply") parts.push(`×${mod.value} ${mod.stat}`);
    }

    if (item.hooks?.onUse) parts.push("Use");
    return parts.length > 0 ? `(${parts.join(", ")})` : "";
  }

  private itemColor(item: Item): number {
    switch (item.type) {
      case "weapon": return 0xff8866;
      case "shield": return 0x66aaff;
      case "armor": return 0x88cc88;
      case "consumable": return 0xff66aa;
      default: return 0xcccccc;
    }
  }

  destroy(): void {
    this.unbindKeys();
    this.container.removeChildren();
  }
}
