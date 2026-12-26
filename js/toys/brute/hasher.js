// A worker. It is told the words once, then it gets pieces of work and answers each of them.
import { createWork } from './work.js';

const work = createWork();
self.onmessage = ({ data }) => {
  if (data.words) { work.learn(data.words); work.prepare(); } else self.postMessage(work.run(data));
};
self.postMessage({ ready: true });
