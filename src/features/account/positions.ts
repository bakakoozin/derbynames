export const positions = {
  jammer: "Jammer",
  pivot: "Pivot",
  blocker: "Bloqueur·euse avant",
  frontInside: "Avant intérieur",
  frontOutside: "Avant extérieur",
} as const;

export type Position = keyof typeof positions;

export function isPosition(value: unknown): value is Position {
  return typeof value === "string" && Object.hasOwn(positions, value);
}
