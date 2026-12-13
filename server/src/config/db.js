import mongoose from 'mongoose';

let isConnected = false;

/**
 * Single shared Mongoose connection pool used across both Express REST routes
 * and the Socket.io gateway (PRD Section 9.2).
 */
export async function connectDB(uri = process.env.MONGO_URI) {
  if (isConnected && mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  const targetUri = uri || 'mongodb://127.0.0.1:27017/airbnb_trip_war_room';

  mongoose.set('strictQuery', true);

  await mongoose.connect(targetUri, {
    maxPoolSize: 25,
    minPoolSize: 5,
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000
  });

  isConnected = true;
  return mongoose.connection;
}

export async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
  }
}

export function getDbHealth() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting'
  };
  const stateCode = mongoose.connection.readyState;
  return {
    stateCode,
    state: states[stateCode] || 'unknown',
    host: mongoose.connection.host || null,
    name: mongoose.connection.name || null
  };
}
