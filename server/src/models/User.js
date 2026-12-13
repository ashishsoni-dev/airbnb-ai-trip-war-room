import mongoose from 'mongoose';
import { ALLOWED_DIETARY_TAGS, ROLES } from '../utils/geo.js';

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80
    },
    passwordHash: {
      type: String,
      required: true
    },
    role: {
      type: String,
      enum: ROLES,
      default: 'planner'
    },
    preferences: {
      dietaryTags: {
        type: [String],
        enum: ALLOWED_DIETARY_TAGS,
        default: []
      },
      budgetCeiling: {
        type: Number,
        min: 10,
        max: 5000,
        default: 150
      }
    },
    refreshTokens: {
      type: [String],
      default: []
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: true }
  }
);

userSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    email: this.email,
    displayName: this.displayName,
    role: this.role,
    preferences: {
      dietaryTags: this.preferences?.dietaryTags || [],
      budgetCeiling: this.preferences?.budgetCeiling ?? 150
    },
    createdAt: this.createdAt
  };
};

export const User = mongoose.models.User || mongoose.model('User', userSchema);
