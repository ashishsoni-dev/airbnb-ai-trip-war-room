import mongoose from 'mongoose';
import { ALLOWED_DIETARY_TAGS } from '../utils/geo.js';

const venueMetadataSchema = new mongoose.Schema(
  {
    venueCode: {
      type: String,
      required: true,
      unique: true,
      trim: true
    },
    destination: {
      type: String,
      required: true,
      trim: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    category: {
      type: String,
      required: true,
      enum: ['dinner', 'lunch', 'breakfast', 'cafe', 'activity', 'lodging', 'bakery', 'food_hall'],
      default: 'activity'
    },
    pricePerPerson: {
      type: Number,
      required: true,
      min: 0.01
    },
    dietaryTags: {
      type: [String],
      enum: ALLOWED_DIETARY_TAGS,
      default: []
    },
    hours: {
      open: {
        type: String,
        required: true
      },
      close: {
        type: String,
        required: true
      },
      is24Hours: {
        type: Boolean,
        default: false
      }
    },
    coordinates: {
      lat: {
        type: Number,
        required: true,
        min: -90,
        max: 90
      },
      lng: {
        type: Number,
        required: true,
        min: -180,
        max: 180
      }
    },
    rating: {
      type: Number,
      min: 1,
      max: 5,
      default: 4.5
    },
    description: {
      type: String,
      required: true,
      trim: true
    },
    imageUrl: {
      type: String,
      default: ''
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: true }
  }
);

// Compound geospatial index per PRD Section 9.2
venueMetadataSchema.index({ destination: 1, 'coordinates.lat': 1, 'coordinates.lng': 1 });

export const VenueMetadata =
  mongoose.models.VenueMetadata || mongoose.model('VenueMetadata', venueMetadataSchema);
