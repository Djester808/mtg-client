import {
  Component,
  Output,
  EventEmitter,
  ElementRef,
  ViewChild,
  OnDestroy,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Input,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subject, firstValueFrom, takeUntil } from 'rxjs';
import { PressGuard } from './press-guard';
import { CardApiService } from '../../services/card-api.service';
import { PrintingsService } from '../../services/printings.service';
import { OfflineNoticeService } from '../../shared/offline-notice.service';
import { LoadErrorComponent } from '../load-error/load-error.component';
import { ScanFrameService } from '../../services/scan-frame.service';
import { CardDto, PrintingDto } from '../../models/card.models';
import { CardFinish } from '../../models/collection.models';
import { CARD_FINISHES } from '../../models/card-finishes';
import { ManaCostComponent } from '../mana-cost/mana-cost.component';
import { SetIconComponent } from '../set-icon/set-icon.component';
import { OracleSymbolsPipe } from '../../pipes/oracle-symbols.pipe';
import { buildTypeLine } from '../../utils/card.utils';
import { matchPrinting } from './printing-match';
import { describeAiError } from '../../utils/http-error.utils';
import { freezeFrame } from '../../shared/layer-motion';
import { DialogFocusDirective } from '../../shared/dialog-focus.directive';
import { LocationSelectComponent } from '../location-select/location-select.component';
import { ScanTarget, ScannerSession } from './scanner-session';
import { CardRegion, drawScanFrame, readAccent, watchAccent } from './scan-overlay';
import { PrintingCodePipe, PrintingLabelPipe } from './printing-label.pipe';
import { SearchInputComponent } from '../search-input/search-input.component';
import { ScanSearch } from './scan-search';
import { TabKeysDirective } from '../../shared/tab-keys.directive';

type ScanState = 'idle' | 'previewing' | 'guess' | 'result' | 'error';

/**
 * What the scanner hands back when the user adds the card: the card, the printing to
 * store, and the finish of the copy. `scryfallId` is null only when no printing could be
 * determined.
 */
export interface ScannedCard {
  oracleId: string;
  scryfallId: string | null;
  finish: CardFinish;
  /** The session's "Filing into" location, or null to leave the row's location as it is. */
  storageLocationId: string | null;
}

// Downsample resolution for edge detection
const DW = 160;
const DH = 90;
const EDGE_THRESH = 35; // Sobel magnitude threshold (0–360)
const PROJ_THRESH = 0.06; // fraction of pixels in a row/col that must be edges
const STABLE_FRAMES = 18; // ~0.6 s at 30 fps before auto-scan
const ALPHA = 0.25; // smoothing factor for bounding box

@Component({
  selector: 'app-card-scanner',
  standalone: true,
  imports: [
    LoadErrorComponent,
    CommonModule,
    ManaCostComponent,
    OracleSymbolsPipe,
    SetIconComponent,
    DialogFocusDirective,
    LocationSelectComponent,
    PrintingLabelPipe,
    PrintingCodePipe,
    TabKeysDirective,
    SearchInputComponent,
  ],
  providers: [ScannerSession, ScanSearch],
  templateUrl: './card-scanner.component.html',
  styleUrls: ['./card-scanner.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CardScannerComponent implements OnDestroy {
  @Output() closed = new EventEmitter<void>();
  @Output() cardFound = new EventEmitter<ScannedCard>();
  /** The target can hold a location (not a wishlist): the session offers "Filing into". */
  @Input() canFile = false;
  /** What the page's list is called: names the add button and the session's "added" line. */
  @Input() target: ScanTarget = 'collection';
  readonly session = inject(ScannerSession);

  readonly lookup = inject(ScanSearch);
  // A retry can return to preview while the previous frame is still in flight.
  private generation = 0;

  readonly finishes = CARD_FINISHES;
  /** Where the segmented control's thumb sits for each finish: its place in `CARD_FINISHES`. */
  readonly finishIndex = Object.fromEntries(CARD_FINISHES.map((f, i) => [f.value, i])) as Record<
    CardFinish,
    number
  >;
  /** Finish of the copy in hand. Kept across Scan again: it is usually the same card. */
  finish: CardFinish = 'nonfoil';

  @ViewChild('videoEl') videoEl!: ElementRef<HTMLVideoElement>;
  @ViewChild('overlayEl') overlayEl!: ElementRef<HTMLCanvasElement>;
  @ViewChild('modal') modalEl!: ElementRef<HTMLElement>;

  state: ScanState = 'idle';
  detectedName = '';
  matchedCard: CardDto | null = null;
  selectedPrinting: PrintingDto | null = null;
  printings: PrintingDto[] = [];
  printingsLoading = false;
  private detectedCollectorNumber: string | null = null;
  private detectedSetName: string | null = null;
  /** Exact printing resolved by the API, when it could determine one. */
  private detectedScryfallId: string | null = null;
  errorMessage = '';
  scanHint = '';
  analyzing = false;
  scanCount = 0;
  cardDetected = false; // true while a card outline is being tracked

  private stream: MediaStream | null = null;
  private active = false;

  // Detection loop
  private rafId: number | null = null;
  private detectCanvas: HTMLCanvasElement | null = null;
  private detectCtx: CanvasRenderingContext2D | null = null;
  private smoothed: CardRegion | null = null;
  /** The frame's colour: the stylesheet's `--accent`, read when the camera starts. */
  private accent = '';
  private stopWatchingAccent: (() => void) | null = null;
  private stableCount = 0;
  private readonly pressGuard = new PressGuard();
  readonly offline = inject(OfflineNoticeService).offline;
  /** The scan in flight was left: its upload is ended, not only ignored. */
  private readonly dropped = new Subject<void>();

  constructor(
    private gameApi: CardApiService,
    private printingsApi: PrintingsService,
    private frames: ScanFrameService,
    private cdr: ChangeDetectorRef,
    private host: ElementRef<HTMLElement>,
  ) {
    // Capture phase, over the backdrop and every control of the dialog.
    host.nativeElement.addEventListener('click', this.pressGuard.swallow, true);
  }

  /** The printing is still unknown: an add now would file the card without one. */
  get addWaits(): boolean {
    return this.printingsLoading && !this.detectedScryfallId;
  }

  /** Why there is no printing to choose. It stays up while its own retry runs. */
  get printingsFailed(): { message: string } | null {
    return this.printings.length || !this.matchedCard
      ? null
      : this.printingsApi.failure(this.matchedCard.oracleId);
  }

  /** An add now would file the card with no printing: the API named none either. */
  get addsWithoutPrinting(): boolean {
    return !this.detectedScryfallId;
  }

  retryPrintings(): void {
    this.loadPrintings(this.matchedCard!.oracleId);
  }

  // ---- display helpers --------------------------------

  get displayImage(): string | null {
    return this.selectedPrinting?.imageUriNormal ?? this.matchedCard?.imageUriNormal ?? null;
  }

  get displaySetCode(): string | null {
    return this.selectedPrinting?.setCode ?? this.matchedCard?.setCode ?? null;
  }

  get displaySetName(): string | null {
    return this.selectedPrinting?.setName ?? null;
  }

  get typeLine(): string {
    return this.matchedCard ? buildTypeLine(this.matchedCard) : '';
  }

  get oracleText(): string {
    return this.selectedPrinting?.oracleText ?? this.matchedCard?.oracleText ?? '';
  }

  get ptLine(): string | null {
    const c = this.matchedCard;
    if (!c) return null;
    if (c.power != null && c.toughness != null) return `${c.power} / ${c.toughness}`;
    if (c.startingLoyalty != null) return `Loyalty: ${c.startingLoyalty}`;
    return null;
  }

  // ---- camera lifecycle --------------------------------

  async startCamera(): Promise<void> {
    this.state = 'previewing';
    this.cdr.markForCheck();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      setTimeout(() => {
        this.videoEl.nativeElement.srcObject = this.stream;
        this.videoEl.nativeElement.play().then(() => {
          this.tryFocus();
          this.active = true;
          this.initDetection();
          this.runDetectionLoop();
        });
      });
    } catch {
      this.state = 'error';
      this.errorMessage = 'Camera access denied. Please allow camera permissions and try again.';
      this.cdr.markForCheck();
    }
  }

  private initDetection(): void {
    this.detectCanvas = document.createElement('canvas');
    this.detectCanvas.width = DW;
    this.detectCanvas.height = DH;
    this.detectCtx = this.detectCanvas.getContext('2d', { willReadFrequently: true })!;
    const overlay = this.overlayEl.nativeElement;
    this.accent = readAccent(overlay);
    this.stopWatchingAccent?.();
    this.stopWatchingAccent = watchAccent(overlay, (accent) => (this.accent = accent));
  }

  private runDetectionLoop(): void {
    if (!this.active || this.state !== 'previewing') return;

    const video = this.videoEl.nativeElement;
    const overlay = this.overlayEl.nativeElement;
    const ctx = overlay.getContext('2d')!;

    overlay.width = video.videoWidth || overlay.clientWidth;
    overlay.height = video.videoHeight || overlay.clientHeight;

    const region = this.detectCard(video);
    this.updateTracking(region, overlay.width, overlay.height);
    this.drawOverlay(ctx, overlay.width, overlay.height);

    this.rafId = requestAnimationFrame(() => this.runDetectionLoop());
  }

  // ---- edge detection ----------------------------------

  private detectCard(video: HTMLVideoElement): CardRegion | null {
    if (!this.detectCtx || video.readyState < 2) return null;

    this.detectCtx.drawImage(video, 0, 0, DW, DH);
    const imgData = this.detectCtx.getImageData(0, 0, DW, DH);
    const gray = this.toGray(imgData.data);
    const edges = this.sobel(gray, DW, DH);

    const xProj = new Float32Array(DW);
    const yProj = new Float32Array(DH);
    for (let y = 0; y < DH; y++)
      for (let x = 0; x < DW; x++) {
        const e = edges[y * DW + x] > EDGE_THRESH ? 1 : 0;
        xProj[x] += e;
        yProj[y] += e;
      }

    for (let i = 0; i < DW; i++) xProj[i] /= DH;
    for (let i = 0; i < DH; i++) yProj[i] /= DW;

    const xBounds = this.findBounds(xProj, DW, PROJ_THRESH);
    const yBounds = this.findBounds(yProj, DH, PROJ_THRESH);
    if (!xBounds || !yBounds) return null;

    const [x0, x1] = xBounds;
    const [y0, y1] = yBounds;
    const rw = x1 - x0;
    const rh = y1 - y0;
    if (rw < 6 || rh < 6) return null;

    // Accept any card-like region (portrait or landscape)
    const ratio = Math.max(rw, rh) / Math.min(rw, rh);
    if (ratio < 1.1 || ratio > 2.2) return null;

    // Require minimum size relative to frame
    if (rw / DW < 0.1 || rh / DH < 0.1) return null;

    return { x: x0 / DW, y: y0 / DH, w: rw / DW, h: rh / DH };
  }

  private toGray(data: Uint8ClampedArray): Float32Array {
    const gray = new Float32Array(DW * DH);
    for (let i = 0; i < DW * DH; i++)
      gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    return gray;
  }

  private sobel(gray: Float32Array, w: number, h: number): Float32Array {
    const out = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx =
          -gray[i - w - 1] +
          gray[i - w + 1] -
          2 * gray[i - 1] +
          2 * gray[i + 1] -
          gray[i + w - 1] +
          gray[i + w + 1];
        const gy =
          -gray[i - w - 1] -
          2 * gray[i - w] -
          gray[i - w + 1] +
          gray[i + w - 1] +
          2 * gray[i + w] +
          gray[i + w + 1];
        out[i] = Math.sqrt(gx * gx + gy * gy);
      }
    return out;
  }

  private findBounds(proj: Float32Array, len: number, thresh: number): [number, number] | null {
    let lo = -1,
      hi = -1;
    for (let i = 0; i < len; i++) {
      if (proj[i] >= thresh) {
        lo = i;
        break;
      }
    }
    for (let i = len - 1; i >= 0; i--) {
      if (proj[i] >= thresh) {
        hi = i;
        break;
      }
    }
    if (lo < 0 || hi <= lo) return null;
    return [lo, hi];
  }

  // ---- tracking & scan trigger -------------------------

  private updateTracking(region: CardRegion | null, vw: number, vh: number): void {
    if (!region) {
      this.stableCount = Math.max(0, this.stableCount - 2);
      if (this.stableCount === 0) {
        this.smoothed = null;
        if (this.cardDetected) {
          this.cardDetected = false;
          this.scanHint = '';
          this.cdr.markForCheck();
        }
      }
      return;
    }

    // Smooth the bounding box in video-pixel space
    const px = { x: region.x * vw, y: region.y * vh, w: region.w * vw, h: region.h * vh };
    if (!this.smoothed) {
      this.smoothed = px;
    } else {
      this.smoothed = {
        x: this.smoothed.x + ALPHA * (px.x - this.smoothed.x),
        y: this.smoothed.y + ALPHA * (px.y - this.smoothed.y),
        w: this.smoothed.w + ALPHA * (px.w - this.smoothed.w),
        h: this.smoothed.h + ALPHA * (px.h - this.smoothed.h),
      };
    }

    this.stableCount = Math.min(this.stableCount + 1, STABLE_FRAMES + 5);

    if (!this.cardDetected && this.stableCount >= 3) {
      this.cardDetected = true;
      this.cdr.markForCheck();
    }

    if (this.cardDetected && this.stableCount >= STABLE_FRAMES && !this.analyzing) {
      this.stableCount = 0;
      this.triggerScan();
    }
  }

  private drawOverlay(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    drawScanFrame(ctx, w, h, this.smoothed, this.analyzing, this.accent, Date.now());
  }

  // ---- scan ------------------------------------------------

  private async triggerScan(): Promise<void> {
    if (!this.active || this.state !== 'previewing' || this.analyzing) return;

    const scan = this.generation;
    this.scanCount++;
    this.analyzing = true;
    this.scanHint = '';
    this.cdr.markForCheck();

    try {
      // Shrunk to the scanner's caps first: the model bills by the pixel, and the API
      // refuses a frame past them.
      const imageBase64 = await this.frames.capture(this.videoEl.nativeElement);
      if (scan !== this.generation) return;
      const result = await firstValueFrom(
        this.gameApi.identifyCard(imageBase64).pipe(takeUntil(this.dropped)),
        { defaultValue: null },
      );

      if (scan !== this.generation) return;

      if (result?.cardName) {
        if (result.verified === false) {
          this.state = 'guess';
          // The number read off the card picks the printing of the card taken.
          this.detectedCollectorNumber = result.collectorNumber ?? null;
          this.lookup.start(result.cardName);
          // Drawn first, to see whether the control with focus went with the camera step. A
          // control that stays ("Filing into", perhaps open) keeps it.
          this.cdr.detectChanges();
          if (this.holdFocus()) this.modalEl.nativeElement.scrollTop = 0;
          return;
        }
        // The API resolves the name against Scryfall and returns the oracleId, so the
        // card can be loaded directly instead of looking it up by name a second time.
        const card = result.oracleId
          ? await firstValueFrom(this.gameApi.loadCard(result.oracleId)).catch(() => null)
          : await firstValueFrom(this.gameApi.getCardByName(result.cardName)).catch(() => null);

        if (scan !== this.generation) return;

        if (card) {
          this.detectedCollectorNumber = result.collectorNumber ?? null;
          // Null when the API could not pin down the printing. Previously this carried
          // the model's set guess, which was frequently wrong and mis-selected the
          // printing below; no value is better than a wrong one.
          this.detectedSetName = result.setName ?? null;
          this.detectedScryfallId = result.scryfallId ?? null;
          this.review(card);
          return;
        }
        this.scanHint = `"${result.cardName}" — not found`;
      } else if (result?.error) {
        this.scanHint = result.error;
        console.error('[CardScanner]', result.error);
      } else {
        this.scanHint = 'No card detected';
      }
    } catch (err) {
      if (scan !== this.generation) return;
      // Provider failures now surface as HTTP errors carrying ProblemDetails rather
      // than a 200 with an `error` field, so read the reason off the response.
      this.scanHint = describeAiError(err, 'Scan failed');
      console.error('[CardScanner] scan failed', err);
    } finally {
      if (scan === this.generation) {
        this.analyzing = false;
        this.stableCount = 0;
        this.cdr.markForCheck();
      }
    }
  }

  scanNow(): void {
    if (!this.cardDetected || this.analyzing) return;
    this.triggerScan();
  }

  choose(card: CardDto): void {
    this.pressGuard.arm();
    this.review(card);
    const modal = this.modalEl.nativeElement;
    modal.scrollTop = 0;
    modal.focus({ preventScroll: true });
  }

  /** Keep focus in the dialog, where Escape and Tab work, when its control went away. */
  private holdFocus(): boolean {
    const modal = this.modalEl.nativeElement;
    if (modal.contains(document.activeElement)) return false;
    // mutation-gate equivalent `{}`: the dialog is on screen whenever it is focused, so nothing scrolls
    // mutation-gate equivalent `false`: the dialog is on screen whenever it is focused, so nothing scrolls
    modal.focus({ preventScroll: true });
    return true;
  }

  private review(card: CardDto): void {
    this.detectedName = card.name;
    this.matchedCard = card;
    this.state = 'result';
    this.cdr.markForCheck();
    this.loadPrintings(card.oracleId);
  }

  // ---- printings ----------------------------------------

  private async loadPrintings(oracleId: string): Promise<void> {
    const scan = this.generation;
    this.printingsLoading = true;
    this.cdr.markForCheck();
    const printings = await firstValueFrom(this.printingsApi.get(oracleId)).catch(() => []);
    if (scan !== this.generation) return;
    this.printings = printings ?? [];
    this.printingsLoading = false;
    this.cdr.markForCheck();

    // Auto-select the best matching printing
    if (this.printings.length > 0) {
      this.selectedPrinting = matchPrinting(this.printings, {
        scryfallId: this.detectedScryfallId,
        setName: this.detectedSetName,
        collectorNumber: this.detectedCollectorNumber,
      });
      this.revealPrinting();
    }
  }

  selectPrinting(p: PrintingDto): void {
    this.selectedPrinting = p;
    this.cdr.markForCheck();
    this.revealPrinting();
  }

  // Let Angular render the strip, then scroll the selected thumb into view.
  private revealPrinting(): void {
    const scan = this.generation;
    setTimeout(() => {
      if (scan !== this.generation) return;
      this.cdr.detectChanges();
      this.scrollSelectedIntoView();
    }, 50);
  }

  selectFinish(finish: CardFinish): void {
    this.finish = finish;
    this.cdr.markForCheck();
  }

  private scrollSelectedIntoView(): void {
    const el = this.host.nativeElement.querySelector(
      '.printing-thumb.selected',
    ) as HTMLElement | null;
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }

  // ---- confirm / retry / close -------------------------

  confirm(): void {
    if (!this.matchedCard || this.addWaits) return;
    // The picked printing wins; without a printing list, the one the API identified.
    const scryfallId = this.selectedPrinting?.scryfallId ?? this.detectedScryfallId;
    const { oracleId, name } = this.matchedCard;
    const storageLocationId = this.session.location();
    this.cardFound.emit({ oracleId, scryfallId, finish: this.finish, storageLocationId });
    // A second press of this one would fall on the backdrop, which closes the scanner.
    this.pressGuard.arm();
    // The session goes on: back to the camera for the next card, into the same location.
    this.session.sent(name, this.target);
    this.retry();
  }

  retry(): void {
    this.generation++;
    this.dropped.next();
    this.lookup.reset();
    this.printingsLoading = false;
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.matchedCard = null;
    this.selectedPrinting = null;
    this.printings = [];
    this.detectedCollectorNumber = null;
    this.detectedSetName = null;
    this.detectedScryfallId = null;
    this.detectedName = '';
    this.scanHint = '';
    this.analyzing = false;
    this.stableCount = 0;
    this.smoothed = null;
    this.cardDetected = false;
    this.state = 'previewing';
    this.cdr.markForCheck();
    setTimeout(() => {
      // The button pressed went with the review.
      this.holdFocus();
      if (this.stream && this.videoEl?.nativeElement) {
        this.videoEl.nativeElement.srcObject = this.stream;
        this.videoEl.nativeElement.play().then(() => {
          this.active = true;
          this.initDetection();
          this.runDetectionLoop();
        });
      }
    });
  }

  close(): void {
    this.stopCamera();
    this.closed.emit();
  }

  ngOnDestroy(): void {
    this.stopCamera();
  }

  private stopCamera(): void {
    this.generation++;
    this.dropped.next();
    this.lookup.reset();
    this.active = false;
    this.stopWatchingAccent?.();
    this.stopWatchingAccent = null;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream && this.videoEl) freezeFrame(this.videoEl.nativeElement);
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }

  private tryFocus(): void {
    try {
      const track = this.stream?.getVideoTracks()[0];
      if (!track) return;
      const caps = track.getCapabilities() as Record<string, unknown>;
      if ('focusMode' in caps)
        track
          .applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] })
          .catch(() => {});
    } catch {
      /* not supported */
    }
  }
}
