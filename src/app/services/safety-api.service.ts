import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import {
  BlockedUser,
  ContentKind,
  HiddenContent,
  ReportContentRequest,
} from '../models/safety.models';

/** `/api/safety`: the signed-in member's reports, hides and blocks (MtgEngine#139). */
@Injectable({ providedIn: 'root' })
export class SafetyApiService {
  private readonly base = '/api/safety';

  constructor(private http: HttpClient) {}

  report(request: ReportContentRequest): Observable<void> {
    return this.http.post<void>(`${this.base}/reports`, request);
  }

  blocks(): Observable<BlockedUser[]> {
    return this.http.get<BlockedUser[]>(`${this.base}/blocks`);
  }

  block(username: string): Observable<void> {
    return this.http.put<void>(`${this.base}/blocks/${encodeURIComponent(username)}`, null);
  }

  unblock(username: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/blocks/${encodeURIComponent(username)}`);
  }

  hidden(): Observable<HiddenContent[]> {
    return this.http.get<HiddenContent[]>(`${this.base}/hidden`);
  }

  hide(kind: Exclude<ContentKind, 'Profile'>, id: string): Observable<void> {
    return this.http.put<void>(`${this.base}/hidden/${kind}/${encodeURIComponent(id)}`, null);
  }

  unhide(kind: Exclude<ContentKind, 'Profile'>, id: string): Observable<void> {
    return this.http.delete<void>(`${this.base}/hidden/${kind}/${encodeURIComponent(id)}`);
  }
}
