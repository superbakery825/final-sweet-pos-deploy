import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { ScanLine, CameraOff, RefreshCw } from "lucide-react";

declare class BarcodeDetector {
  constructor(options?: { formats: string[] });
  detect(image: HTMLVideoElement | HTMLCanvasElement | ImageBitmap): Promise<Array<{ rawValue: string }>>;
  static getSupportedFormats(): Promise<string[]>;
}

interface CameraScannerProps {
  open: boolean;
  onClose: () => void;
  onDetected: (barcode: string) => void;
}

export function CameraScanner({ open, onClose, onDetected }: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const detectorRef = useRef<BarcodeDetector | null>(null);
  const detectedRef = useRef(false);
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");

  const stopCamera = () => {
    if (rafRef.current) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    if (streamRef.current) { streamRef.current.getTracks().forEach(t => t.stop()); streamRef.current = null; }
    setScanning(false);
  };

  const startCamera = async (facing: "environment" | "user") => {
    stopCamera();
    setError("");
    detectedRef.current = false;

    // Check BarcodeDetector support
    if (!("BarcodeDetector" in window)) {
      setError("Your browser doesn't support camera barcode scanning. Use Chrome on Android, or type the barcode manually.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } }
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const formats = await BarcodeDetector.getSupportedFormats();
      detectorRef.current = new BarcodeDetector({ formats });
      setScanning(true);
      scanLoop();
    } catch (e: any) {
      if (e.name === "NotAllowedError") {
        setError("Camera permission denied. Please allow camera access in your browser settings.");
      } else if (e.name === "NotFoundError") {
        setError("No camera found on this device.");
      } else {
        setError("Could not open camera: " + (e.message || e.name));
      }
    }
  };

  const scanLoop = () => {
    const scan = async () => {
      if (!videoRef.current || !detectorRef.current || detectedRef.current) return;
      if (videoRef.current.readyState === videoRef.current.HAVE_ENOUGH_DATA) {
        try {
          const results = await detectorRef.current.detect(videoRef.current);
          if (results.length > 0 && !detectedRef.current) {
            detectedRef.current = true;
            const code = results[0].rawValue;
            stopCamera();
            onDetected(code);
            onClose();
            return;
          }
        } catch (_) {}
      }
      rafRef.current = requestAnimationFrame(scan);
    };
    rafRef.current = requestAnimationFrame(scan);
  };

  useEffect(() => {
    if (open) {
      startCamera(facingMode);
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [open]);

  const handleFlip = () => {
    const next = facingMode === "environment" ? "user" : "environment";
    setFacingMode(next);
    startCamera(next);
  };

  const handleClose = () => { stopCamera(); onClose(); };

  return (
    <Dialog open={open} onOpenChange={handleClose}>
      <DialogContent className="max-w-sm p-4">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanLine className="h-5 w-5" /> Scan Barcode
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3">
          <div className="relative rounded-lg overflow-hidden bg-black w-full aspect-square">
            <video
              ref={videoRef}
              className="w-full h-full object-cover"
              playsInline
              muted
              autoPlay
            />

            {scanning && (
              <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                <div className="w-52 h-52 relative">
                  <div className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-primary rounded-tl" />
                  <div className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-primary rounded-tr" />
                  <div className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-primary rounded-bl" />
                  <div className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-primary rounded-br" />
                  <div className="absolute top-1/2 -translate-y-1/2 left-2 right-2 h-0.5 bg-primary/80 animate-pulse" />
                </div>
              </div>
            )}

            {!scanning && !error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center text-white gap-2">
                <CameraOff className="h-10 w-10 opacity-50" />
                <span className="text-sm opacity-60">Starting camera…</span>
              </div>
            )}

            {error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-5 bg-black/80">
                <CameraOff className="h-10 w-10 text-red-400" />
                <span className="text-xs text-red-300 text-center leading-relaxed">{error}</span>
                {!error.includes("doesn't support") && (
                  <Button size="sm" variant="secondary" onClick={() => startCamera(facingMode)}>
                    <RefreshCw className="h-3 w-3 mr-1" /> Retry
                  </Button>
                )}
              </div>
            )}

            {scanning && (
              <button
                onClick={handleFlip}
                className="absolute top-2 right-2 bg-black/50 text-white rounded-full p-1.5 text-xs"
                title="Flip camera"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            )}
          </div>

          <p className="text-xs text-center text-muted-foreground">
            Point your camera at a barcode — it detects automatically
          </p>

          <Button variant="outline" className="w-full" onClick={handleClose}>Cancel</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
