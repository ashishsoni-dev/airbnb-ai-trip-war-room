import mongoose from 'mongoose';
import { Trip } from '../models/Trip.js';
import { ItineraryItem } from '../models/ItineraryItem.js';

const roomsCache = new Map();

const VALID_TRANSITIONS = {
  drafting: ['voting', 'locked'],
  voting: ['drafting', 'locked'],
  locked: ['drafting']
};

function serializeItem(doc) {
  const obj = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  return {
    ...obj,
    _id: obj._id.toString(),
    tripId: obj.tripId.toString(),
    venueId: obj.venueId ? obj.venueId.toString() : null,
    pinnedByUserId: obj.pinnedByUserId ? obj.pinnedByUserId.toString() : null
  };
}

class BoardStateManager {
  constructor() {
    this.rooms = roomsCache;
  }

  async getOrLoadRoom(tripId) {
    const key = String(tripId);
    if (this.rooms.has(key)) {
      return this.rooms.get(key);
    }

    const trip = await Trip.findById(key);
    if (!trip) return null;

    const dbItems = await ItineraryItem.find({ tripId: trip._id }).sort({
      dayIndex: 1,
      startTime: 1
    });

    const itemsMap = new Map();
    dbItems.forEach((item) => {
      const serialized = serializeItem(item);
      itemsMap.set(serialized._id, serialized);
    });

    const roomState = {
      tripId: key,
      leaderUserId: trip.leaderUserId.toString(),
      destination: trip.destination,
      totalBudget: trip.totalBudget,
      totalBudgetCents: trip.totalBudgetCents,
      lockRoom: Boolean(trip.settings?.lockRoom),
      leaderDisconnected: false,
      disconnectTimer: null,
      onlineUsers: new Map(),
      items: itemsMap,
      dirtyItemIds: new Set(),
      flushTimer: null
    };

    this.rooms.set(key, roomState);
    return roomState;
  }

  getItemsArray(roomState) {
    return Array.from(roomState.items.values()).sort((a, b) => {
      if (a.dayIndex !== b.dayIndex) return a.dayIndex - b.dayIndex;
      return String(a.startTime).localeCompare(String(b.startTime));
    });
  }

  scheduleFlush(roomState) {
    if (roomState.flushTimer) return;
    roomState.flushTimer = setTimeout(async () => {
      roomState.flushTimer = null;
      await this.flushDirtyItems(roomState.tripId);
    }, 400);
  }

  async flushDirtyItems(tripId) {
    const roomState = this.rooms.get(String(tripId));
    if (!roomState || roomState.dirtyItemIds.size === 0) return;

    const ids = Array.from(roomState.dirtyItemIds);
    roomState.dirtyItemIds.clear();

    const ops = [];
    for (const id of ids) {
      const item = roomState.items.get(id);
      if (!item) continue;
      ops.push({
        updateOne: {
          filter: { _id: new mongoose.Types.ObjectId(id) },
          update: {
            $set: {
              dayIndex: item.dayIndex,
              startTime: item.startTime,
              endTime: item.endTime,
              lifecycleStage: item.lifecycleStage,
              positionVersion: item.positionVersion,
              votes: item.votes || {}
            }
          }
        }
      });
    }

    if (ops.length > 0) {
      await ItineraryItem.bulkWrite(ops);
    }
  }

  async pinItem({ tripId, user, payload }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
    if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot pin itinerary items.'), { status: 403 });
    }
    if (room.lockRoom && user.roomRole !== 'leader' && user.role !== 'admin') {
      throw Object.assign(new Error('Room is locked by Leader.'), { status: 403 });
    }

    const {
      venueId = null,
      venueCode = null,
      title,
      category = 'activity',
      pricePerPerson = 0,
      dietaryTags = [],
      dayIndex = 1,
      startTime = '12:00',
      endTime = '13:30'
    } = payload || {};

    if (!title || !String(title).trim()) {
      throw Object.assign(new Error('Item title is required.'), { status: 400 });
    }

    const createdDoc = await ItineraryItem.create({
      tripId: room.tripId,
      venueId: venueId && mongoose.Types.ObjectId.isValid(venueId) ? venueId : null,
      venueCode,
      title: String(title).trim(),
      category,
      pricePerPerson: Number(pricePerPerson) || 0,
      dietaryTags: Array.isArray(dietaryTags) ? dietaryTags : [],
      dayIndex: Math.max(1, Number(dayIndex) || 1),
      startTime,
      endTime,
      lifecycleStage: 'drafting',
      pinnedByUserId: user.id,
      pinnedByName: user.displayName || 'Traveler',
      positionVersion: 1
    });

    const item = serializeItem(createdDoc);
    room.items.set(item._id, item);

    return { item, items: this.getItemsArray(room) };
  }

  async moveItem({ tripId, user, payload }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
    if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot move itinerary items.'), { status: 403 });
    }

    const { itemId, dayIndex, startTime, endTime, expectedVersion, positionVersion } = payload || {};
    const item = room.items.get(String(itemId));
    if (!item) {
      throw Object.assign(new Error('Itinerary item not found.'), { status: 404 });
    }

    if (item.lifecycleStage === 'locked') {
      return {
        conflict: {
          conflictType: 'lockedItem',
          itemIds: [item._id],
          details: `"${item.title}" is Locked and cannot be moved without Leader override.`,
          currentItem: item
        }
      };
    }

    if (item.lifecycleStage === 'voting') {
      return {
        conflict: {
          conflictType: 'votingInProgress',
          itemIds: [item._id],
          details: `"${item.title}" is currently in an active contested-slot vote.`,
          currentItem: item
        }
      };
    }

    const clientVersion = Number(expectedVersion ?? positionVersion);
    if (!Number.isNaN(clientVersion) && clientVersion !== item.positionVersion) {
      return {
        conflict: {
          conflictType: 'staleVersion',
          itemIds: [item._id],
          details: `Concurrent edit conflict on "${item.title}": expected v${clientVersion}, server is at v${item.positionVersion}.`,
          expectedVersion: clientVersion,
          actualVersion: item.positionVersion,
          currentItem: item
        }
      };
    }

    if (dayIndex !== undefined) item.dayIndex = Math.max(1, Number(dayIndex) || item.dayIndex);
    if (startTime) item.startTime = String(startTime);
    if (endTime) item.endTime = String(endTime);
    item.positionVersion += 1;
    item.updatedAt = new Date().toISOString();

    room.items.set(item._id, item);
    room.dirtyItemIds.add(item._id);
    this.scheduleFlush(room);

    return { item, items: this.getItemsArray(room) };
  }

  async transitionStage({ tripId, user, payload }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });

    const { itemId, targetStage, overrideLock = false } = payload || {};
    const item = room.items.get(String(itemId));
    if (!item) {
      throw Object.assign(new Error('Itinerary item not found.'), { status: 404 });
    }

    const isLeaderOrAdmin = user.roomRole === 'leader' || user.role === 'admin';

    if (targetStage === 'locked' || item.lifecycleStage === 'locked') {
      if (!isLeaderOrAdmin) {
        throw Object.assign(
          new Error('Forbidden: Only the Trip Leader can lock or unlock itinerary items.'),
          { status: 403 }
        );
      }
      if (room.leaderDisconnected && user.role !== 'admin') {
        throw Object.assign(
          new Error('Room lock mutations are frozen while Trip Leader is disconnected.'),
          { status: 409 }
        );
      }
    } else if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot change item lifecycle stage.'), {
        status: 403
      });
    }

    const allowedNext = VALID_TRANSITIONS[item.lifecycleStage] || [];
    if (!allowedNext.includes(targetStage)) {
      throw Object.assign(
        new Error(`Invalid lifecycle transition from '${item.lifecycleStage}' to '${targetStage}'.`),
        { status: 400 }
      );
    }

    if (item.lifecycleStage === 'locked' && targetStage === 'drafting' && !overrideLock) {
      throw Object.assign(
        new Error('Unlocking a finalized item requires explicit Leader overrideLock=true.'),
        { status: 400 }
      );
    }

    item.lifecycleStage = targetStage;
    item.positionVersion += 1;
    item.updatedAt = new Date().toISOString();

    room.items.set(item._id, item);
    room.dirtyItemIds.add(item._id);
    await this.flushDirtyItems(tripId);

    return { item, items: this.getItemsArray(room) };
  }

  async removeItem({ tripId, user, itemId }) {
    const room = await this.getOrLoadRoom(tripId);
    if (!room) throw Object.assign(new Error('Trip Room not found.'), { status: 404 });
    if (user.roomRole === 'viewer') {
      throw Object.assign(new Error('Forbidden: Viewers cannot remove itinerary items.'), { status: 403 });
    }

    const item = room.items.get(String(itemId));
    if (!item) {
      throw Object.assign(new Error('Itinerary item not found.'), { status: 404 });
    }

    if (item.lifecycleStage === 'locked' && user.roomRole !== 'leader' && user.role !== 'admin') {
      throw Object.assign(new Error('Forbidden: Cannot remove a Locked item without Leader override.'), {
        status: 403
      });
    }

    room.items.delete(String(itemId));
    room.dirtyItemIds.delete(String(itemId));
    await ItineraryItem.deleteOne({ _id: itemId });

    return { removedItemId: String(itemId), items: this.getItemsArray(room) };
  }

  invalidateRoom(tripId) {
    const room = this.rooms.get(String(tripId));
    if (room?.flushTimer) clearTimeout(room.flushTimer);
    if (room?.disconnectTimer) clearTimeout(room.disconnectTimer);
    this.rooms.delete(String(tripId));
  }
}

export const boardStateManager = new BoardStateManager();