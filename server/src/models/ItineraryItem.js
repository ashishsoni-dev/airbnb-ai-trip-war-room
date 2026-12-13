import mongoose from 'mongoose';

const itineraryItemSchema = new mongoose.Schema(
  {
    tripId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Trip',
      required: true
    },
    venueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'VenueMetadata',
      default: null
    },
    venueCode: {
      type: String,
      default: null
    },
    title: {
      type: String,
      required: true,
      trim: true
    },
    category: {
      type: String,
      default: 'activity'
    },
    pricePerPerson: {
      type: Number,
      required: true,
      min: 0
    },
    dietaryTags: {
      type: [String],
      default: []
    },
    dayIndex: {
      type: Number,
      required: true,
      min: 1
    },
    startTime: {
      type: String,
      required: true
    },
    endTime: {
      type: String,
      required: true
    },
    lifecycleStage: {
      type: String,
      enum: ['drafting', 'voting', 'locked'],
      default: 'drafting'
    },
    pinnedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    pinnedByName: {
      type: String,
      default: 'Traveler'
    },
    positionVersion: {
      type: Number,
      required: true,
      default: 1,
      min: 1
    },
    votes: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    voteOptions: {
      type: [mongoose.Schema.Types.Mixed],
      default: []
    },
    voteClosesAt: {
      type: Date,
      default: null
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: true }
  }
);

// Compound schedule index per PRD Section 9.2
itineraryItemSchema.index({ tripId: 1, dayIndex: 1 });

export const ItineraryItem =
  mongoose.models.ItineraryItem || mongoose.model('ItineraryItem', itineraryItemSchema);
