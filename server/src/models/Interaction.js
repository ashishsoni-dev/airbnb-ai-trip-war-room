import mongoose from 'mongoose';

const interactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    tripId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Trip',
      default: null
    },
    venueId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'VenueMetadata',
      default: null
    },
    destination: {
      type: String,
      required: true,
      trim: true
    },
    category: {
      type: String,
      required: true,
      trim: true
    },
    liked: {
      type: Boolean,
      default: true
    },
    coTraveledWith: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      }
    ]
  },
  {
    timestamps: { createdAt: true, updatedAt: false }
  }
);

interactionSchema.index({ userId: 1, destination: 1 });

export const Interaction =
  mongoose.models.Interaction || mongoose.model('Interaction', interactionSchema);
