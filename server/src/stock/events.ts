import { EventEmitter } from 'node:events';
import type { Observation, StockStatus } from '../connectors/types.js';

export interface ObservationEvent {
  observation: Required<Pick<Observation, 'productId' | 'retailerId' | 'scope' | 'status' | 'source'>> & Observation;
  previousStatus: StockStatus | null;
}

/** Bus d'événements interne : les alertes s'abonnent aux nouvelles observations. */
export const stockEvents = new EventEmitter();
