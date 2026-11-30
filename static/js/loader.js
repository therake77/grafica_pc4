import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

// One shared loader. The meshopt decoder lets us load models optimized with
// `gltf-transform optimize --compress meshopt` (recommended for anime/VRM-style models).
const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

// Resolves with the glTF, rejects on a bad path or broken file (the old loader hung forever).
export const loadGLTF = (url) => gltfLoader.loadAsync(url);
