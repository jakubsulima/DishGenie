package org.jakub.backendapi.controllers;
import jakarta.validation.Valid;
import org.jakub.backendapi.dto.OfferImportDto.*;
import org.jakub.backendapi.services.OfferImportService;
import org.jakub.backendapi.services.LidlLeafletImportService;
import org.springframework.http.MediaType;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import java.util.*;
@RestController
@RequestMapping("/admin/offer-imports")
public class OfferImportController {
    private final org.jakub.backendapi.services.LidlReviewCaptureService capture;
    private final OfferImportService imports;
    private final LidlLeafletImportService leaflet;
    public OfferImportController(OfferImportService imports, org.jakub.backendapi.services.LidlReviewCaptureService capture,
                                 LidlLeafletImportService leaflet) {
        this.imports = imports; this.capture = capture; this.leaflet = leaflet;
    }
    @GetMapping("/leaflet-comparison") public OfferImportService.Comparison comparison() { return imports.comparison(); }
    @GetMapping("/source-runs") public java.util.List<org.jakub.backendapi.services.LidlReviewCaptureService.Run> runs() { return capture.recent(); }
    @GetMapping("/{id}/source/{index}/{fragment}") public ResponseEntity<byte[]> excerpt(@PathVariable UUID id, @PathVariable int index,
                                                                                         @PathVariable String fragment) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).contentType(MediaType.IMAGE_JPEG)
                .body(leaflet.preview(imports.leafletEvidence(id, index), fragment));
    }
    @PostMapping("/capture-lidl-review") public org.jakub.backendapi.services.LidlReviewCaptureService.Run capture() { return capture.capture(); }
    @GetMapping public List<View> recent() { return imports.recent(); }
    @PostMapping public View ingest(@Valid @RequestBody Input input) { return imports.ingest(input); }
    @PostMapping("/{id}/review") public View review(@PathVariable UUID id, @Valid @RequestBody Review input) { return imports.review(id, input); }
}
