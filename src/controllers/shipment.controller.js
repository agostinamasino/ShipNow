import * as service from '../services/shipment.service.js';

export const list = async (req, res) => res.json(await service.getShipments(req.query));
export const get = async (req, res) => res.json(await service.getShipment(req.params.id));
export const tracking = async (req, res) => res.json(await service.getTracking(req.params.id));
export const create = async (req, res) => res.status(201).json(await service.createShipment(req.body));
export const update = async (req, res) => res.json(await service.updateShipment(req.params.id, req.body));
export const remove = async (req, res) => { await service.deleteShipment(req.params.id); res.status(204).end(); };
