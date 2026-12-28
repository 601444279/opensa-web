import { levelBenchmark } from './pet_simulation.ts';

self.onmessage = ({ data }: MessageEvent<{ key: string; args: Parameters<typeof levelBenchmark> }>) => {
  self.postMessage({ key: data.key, scores: levelBenchmark(...data.args) });
};
