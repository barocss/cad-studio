// Runtime extension bootstrapper registering optional `@barocss/plugin-*` capabilities
// into `@barocss/cad-model/util/extensions` on both the Studio UI main thread and Web Worker
// so Sketch Text rendering/exploding (`plugin:vcarve-text`), Point Clouds, TPMS Lattice/3MF,
// and AI Profile Similarity work seamlessly after plugin decoupling (#4852).
import { EXTENSION_KEYS, hasExtension, registerExtension } from '@barocss/cad-model/util/extensions';
import {
  buildProfileSimilarityIndex,
  compileCopilotGraphToBrep,
  queryProfileSimilarity,
  runCopilot30PromptBenchmark,
} from '@barocss/plugin-ai-diff';
import { readPointCloud } from '@barocss/plugin-convergent-mesh';
import {
  analyzeAmManifoldAndSupports,
  build3mfPackageFiles,
  evaluateTpmsField,
  generateTpmsLatticeMesh,
  runSimpTopologyOptimization2D,
} from '@barocss/plugin-lattice-3mf';
import { explodeTextContours } from '@barocss/plugin-vcarve-text';

let registered = false;

export function registerDefaultCadExtensions(): void {
  if (registered && hasExtension(EXTENSION_KEYS.vcarveText)) return;
  if (!hasExtension(EXTENSION_KEYS.vcarveText)) {
    registerExtension(EXTENSION_KEYS.vcarveText, {
      explodeTextContours,
    });
  }
  if (!hasExtension(EXTENSION_KEYS.aiDiff)) {
    registerExtension(EXTENSION_KEYS.aiDiff, {
      compileCopilotGraphToBrep,
      runCopilot30PromptBenchmark,
      buildProfileSimilarityIndex,
      queryProfileSimilarity,
    });
  }
  if (!hasExtension(EXTENSION_KEYS.convergentMesh)) {
    registerExtension(EXTENSION_KEYS.convergentMesh, {
      readPointCloud,
    });
  }
  if (!hasExtension(EXTENSION_KEYS.lattice3mf)) {
    registerExtension(EXTENSION_KEYS.lattice3mf, {
      evaluateTpmsField,
      generateTpmsLatticeMesh,
      analyzeAmManifoldAndSupports,
      runSimpTopologyOptimization2D,
      build3mfPackageFiles,
    });
  }
  registered = true;
}

registerDefaultCadExtensions();
