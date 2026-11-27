import EventEmitter from "events";

const emitter = new EventEmitter();

export function emit(eventName, payload) {
  // keep minimal: emit for in-process listeners; tests can attach listeners
  emitter.emit(eventName, payload);
}

export function on(eventName, handler) {
  emitter.on(eventName, handler);
}

export default { emit, on };
