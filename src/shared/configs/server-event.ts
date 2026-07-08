import { EventEmitter } from 'events';
import Logger from '@/shared/configs/logger.js';

type TypedEmitter<T extends { [K in keyof T]: (...args: any[]) => void }> = {
    on<K extends keyof T>(event: K, listener: T[K]): TypedEmitter<T>;
    off<K extends keyof T>(event: K, listener: T[K]): TypedEmitter<T>;
    once<K extends keyof T>(event: K, listener: T[K]): TypedEmitter<T>;
    emit<K extends keyof T>(event: K, ...args: Parameters<T[K]>): boolean;
    removeAllListeners<K extends keyof T>(event?: K): TypedEmitter<T>;
};

const eventEmitter: TypedEmitter<ServerEvents> = new EventEmitter();

// A Node EventEmitter with no 'error' listener throws on emit('error', ...)
// and crashes the process — event handlers emit it when they fail.
(eventEmitter as any).on('error', (error: unknown) => {
    Logger.error(`Server event error: ${error}`);
});

export default eventEmitter;
