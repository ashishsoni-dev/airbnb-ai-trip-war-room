import http from 'http';
import dotenv from 'dotenv';
import { Server as SocketIOServer } from 'socket.io';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { attachTripGateway } from './sockets/tripGateway.js';

dotenv.config();

const PORT = Number(process.env.PORT) || 5000;

async function bootstrap() {
  await connectDB(process.env.MONGO_URI);

  const app = createApp();
  const httpServer = http.createServer(app);

  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: process.env.CLIENT_URL || '*',
      methods: ['GET', 'POST', 'PATCH', 'DELETE']
    }
  });

  attachTripGateway(io);
  app.set('io', io);

  httpServer.listen(PORT, () => {
    console.log(`[Airbnb Trip War Room] Server + Socket.io listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});