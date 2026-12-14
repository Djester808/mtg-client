import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

/**
 * What `/api/auth/login` and `/api/auth/register` return.
 *
 * `username` is the server's spelling and is the authoritative one — login accepts either
 * a username or an email address, so it is frequently not what the caller typed. This
 * interface omitted it, which left the effects echoing the request instead.
 */
interface AuthResponse {
  token: string;
  username: string;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly base = '/api/auth';

  constructor(private http: HttpClient) {}

  register(
    username: string,
    email: string,
    password: string,
    acceptedTerms = false,
  ): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.base}/register`, {
      username,
      email,
      password,
      acceptedTerms,
    });
  }

  /**
   * Signs out the session `token` belongs to. The store has already forgotten it by the time
   * this runs, so the caller hands it over and the interceptor leaves the header alone.
   */
  logout(token: string | null): Observable<void> {
    return this.http.post<void>(
      `${this.base}/logout`,
      {},
      {
        withCredentials: true,
        ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
      },
    );
  }

  login(username: string, password: string, rememberMe?: boolean): Observable<AuthResponse> {
    return this.http.post<AuthResponse>(`${this.base}/login`, {
      username,
      password,
      ...(rememberMe === undefined ? {} : { rememberMe }),
    });
  }
}
