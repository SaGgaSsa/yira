import { WORK_ACTION_NAMES, type WorkActionName, type WorkActions } from '@shared/workApi'
import type { WorkStore } from './workStoreContract'

const EVENTS_LIMIT = 200

export interface WorkCallerOptions {
  store: WorkStore
  openSession: WorkActions['openSession']
  deliverMessage: WorkActions['deliverMessage']
}

function isWorkActionName(value: unknown): value is WorkActionName {
  return (WORK_ACTION_NAMES as readonly unknown[]).includes(value)
}

/** Calls one registry action by name for the interface. The store validates the arguments. */
export function createWorkCaller({ store, openSession, deliverMessage }: WorkCallerOptions) {
  return async (name: unknown, args: unknown): Promise<unknown> => {
    if (!isWorkActionName(name) || !Array.isArray(args)) throw new Error('Invalid work action')
    if (name === 'openSession') return openSession(args[0])
    if (name === 'deliverMessage') return deliverMessage(args[0])
    if (name === 'events') return store.events(args[0], EVENTS_LIMIT)
    const action = store[name] as (...input: unknown[]) => unknown
    return action.apply(store, args)
  }
}
