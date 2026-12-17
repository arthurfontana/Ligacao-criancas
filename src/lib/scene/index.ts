// Cena do personagem: Papai Noel desenhado (santa.ts), foto parada (photo.ts), foto viva (vivo/) e avatar 3D (avatar3d.ts).
// Contrato em ./api.ts; mantém as mesmas exportações do stub original.
export type * from "./api";
export { createSantaScene } from "./santa";
export { createPhotoScene } from "./photo";
export { createLivePhotoScene } from "./vivo";
export { createAvatar3DScene } from "./avatar3d";
export { viewFor } from "./view";
export { mouthTarget, mouthStep } from "./mouth";
