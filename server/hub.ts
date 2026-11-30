import type { Server } from 'socket.io';

/** Thin wrapper around Socket.IO so services can emit without importing the server. */
let io: Server | null = null;

export function setIo(server: Server) {
  io = server;
}

export const hub = {
  toUser(userId: number, event: string, payload: unknown) {
    io?.to(`user:${userId}`).emit(event, payload);
  },
  toRoom(roomId: string, event: string, payload: unknown) {
    io?.to(`room:${roomId}`).emit(event, payload);
  },
  toAll(event: string, payload: unknown) {
    io?.emit(event, payload);
  },
  socketsOfUser(userId: number): number {
    return io?.sockets.adapter.rooms.get(`user:${userId}`)?.size ?? 0;
  },
};
