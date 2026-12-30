import { Injectable, MessageEvent } from '@nestjs/common';
import { Observable, Subject, filter, interval, map, merge } from 'rxjs';

export type RealtimeEventType =
  | 'CONNECTED'
  | 'HEARTBEAT'
  | 'NOTIFICATION_CREATED'
  | 'ASSESSMENT_SUBMITTED'
  | 'EVIDENCE_UPDATED'
  | 'AI_JOB_UPDATED'
  | 'REVIEW_COMPLETED'
  | 'HANDOFF_UPDATED'
  | 'PUBLICATION_UPDATED'
  | 'APPEAL_UPDATED'
  | 'PROFILE_ISSUE_UPDATED';

export interface RealtimeTarget {
  userIds?: string[];
  facultyIds?: string[];
  roles?: Array<'STUDENT' | 'STAFF' | 'ADMIN'>;
  broadcastAll?: boolean;
}

export interface RealtimeEnvelope {
  type: RealtimeEventType;
  target: RealtimeTarget;
  payload: Record<string, unknown>;
  timestamp: string;
}

export interface RealtimeUserContext {
  id: string;
  role: string;
  facultyId?: string | null;
}

@Injectable()
export class RealtimeService {
  private readonly subject = new Subject<RealtimeEnvelope>();

  emit(type: RealtimeEventType, target: RealtimeTarget, payload: Record<string, unknown> = {}) {
    this.subject.next({
      type,
      target,
      payload,
      timestamp: new Date().toISOString(),
    });
  }

  private matchesTarget(user: RealtimeUserContext, target: RealtimeTarget): boolean {
    if (target.broadcastAll) return true;
    if (target.userIds?.includes(user.id)) return true;
    if (user.role === 'STAFF' && user.facultyId && target.facultyIds?.includes(user.facultyId)) return true;
    if (target.roles?.includes(user.role as 'STUDENT' | 'STAFF' | 'ADMIN')) return true;
    return false;
  }

  streamForUser(user: RealtimeUserContext): Observable<MessageEvent> {
    const connected$ = new Observable<MessageEvent>((subscriber) => {
      subscriber.next({
        data: {
          type: 'CONNECTED',
          payload: { userId: user.id, role: user.role },
          timestamp: new Date().toISOString(),
        },
      });
      subscriber.complete();
    });

    const events$ = this.subject.asObservable().pipe(
      filter((env) => this.matchesTarget(user, env.target)),
      map((env): MessageEvent => ({
        data: {
          type: env.type,
          payload: env.payload,
          timestamp: env.timestamp,
        },
      })),
    );

    const heartbeat$ = interval(25_000).pipe(
      map((): MessageEvent => ({
        data: {
          type: 'HEARTBEAT',
          payload: {},
          timestamp: new Date().toISOString(),
        },
      })),
    );

    return merge(connected$, events$, heartbeat$);
  }
}
