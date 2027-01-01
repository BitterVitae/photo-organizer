import type { PhotoClient } from '@photo-organizer/api/commands';
import { IPC } from '@photo-organizer/foundation';
import { mountApp } from '@photo-organizer/ui';

const client = (window as unknown as Record<string, PhotoClient>)[IPC.bridge]!;
// $state 프록시는 IPC 로 보낼 수 없어 평범한 객체로 바꿔 보낸다.
void mountApp(document.getElementById('app')!, {
  call: (name, args) => client.call(name, JSON.parse(JSON.stringify(args))),
  thumbnail: (id) => client.thumbnail(id),
  preview: (id) => client.preview(id),
}, { trafficLights: true });
