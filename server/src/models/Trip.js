import mongoose from 'mongoose';

const tripSchema = new mongoose.Schema(
  {
    tripCode: {
      type: String,
      unique: true,
      sparse: true,
      trim: true
    },
    inviteCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140
    },
    leaderUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true
    },
    destination: {
      type: String,
      required: true,
      trim: true
    },
    startDate: {
      type: String,
      required: true
    },
    endDate: {
      type: String,
      required: true
    },
    totalBudget: {
      type: Number,
      required: true,
      min: 0
    },
    totalBudgetCents: {
      type: Number,
      required: true,
      min: 0
    },
    participantIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User'
      }
    ],
    participantRoles: {
      type: Map,
      of: String,
      default: {}
    },
    status: {
      type: String,
      enum: ['drafting', 'live', 'finalized', 'completed'],
      default: 'drafting'
    },
    settings: {
      maxParticipants: {
        type: Number,
        min: 2,
        max: 50,
        default: 12
      },
      aiVerbosity: {
        type: String,
        enum: ['concise', 'detailed'],
        default: 'concise'
      },
      lockRoom: {
        type: Boolean,
        default: false
      }
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: true }
  }
);

export const Trip = mongoose.models.Trip || mongoose.model('Trip', tripSchema);
