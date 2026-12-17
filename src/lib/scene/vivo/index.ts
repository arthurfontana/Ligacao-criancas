// Foto viva: implementação em andamento (coordenação). Por enquanto cai na foto parada.
import type { CreateLivePhotoScene } from "../api";
import { createPhotoScene } from "../photo";

export const createLivePhotoScene: CreateLivePhotoScene = (root, photoUrl) => createPhotoScene(root, photoUrl);
