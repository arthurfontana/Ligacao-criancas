// Cena do personagem: Papai Noel animado (santa.ts) e personagem de foto estática (photo.ts).
// Contrato em ./api.ts; mantém as mesmas exportações do stub original.
export type * from "./api";
export { createSantaScene } from "./santa";
export { createPhotoScene } from "./photo";
export { viewFor } from "./view";
export { mouthTarget, mouthStep } from "./mouth";
