const ch = new MessageChannel(), waiting: (() => void)[] = [];
ch.port1.onmessage = () => waiting.shift()?.();
/** Lets the page respond between chunks of work. Unlike setTimeout, browsers don't slow this down in background tabs. */
export const breathe = () => new Promise<void>((ok) => { waiting.push(ok); ch.port2.postMessage(0); });
