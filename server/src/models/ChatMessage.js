import mongoose from 'mongoose';

const chatMessageSchema = new mongoose.Schema(
  {
    tripId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Trip',
      required: true
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null
    },
    senderName: {
      type: String,
      required: true,
      default: 'System'
    },
    type: {
      type: String,
      enum: ['chat', 'ai_answer', 'system', 'conflict'],
      default: 'chat'
    },
    body: {
      type: String,
      required: true,
      maxlength: 2000
    },
    reactions: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {}
    },
    ts: {
      type: Number,
      default: () => Date.now()
    }
  },
  {
    timestamps: { createdAt: true, updatedAt: false }
  }
);

chatMessageSchema.index({ tripId: 1, ts: 1 });

export const ChatMessage =
  mongoose.models.ChatMessage || mongoose.model('ChatMessage', chatMessageSchema);
