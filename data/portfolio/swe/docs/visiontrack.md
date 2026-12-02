# visiontrack: detect, segment and track on your own data

**Goal.** Build a vision pipeline on data you collect yourself: label 600–1,000 images of 5–8 object classes, fine-tune a detector that beats a zero-shot baseline on a held-out test split, add masks with SAM 2 and multi-object tracking on video, and serve it with a measured CPU and GPU latency table.

**Why.** Most vision portfolios stop at a notebook on a public dataset. Owning the data, the labels and the evaluation is the part vision teams test for in interviews, and the detector and masks become services that rover and studio call.

**Scope.** MVP: a labelled dataset with a datasheet and a scene-based split; zero-shot and COCO-pretrained baselines; a fine-tuned YOLO-family model and an RT-DETR model; SAM 2 masks prompted by boxes; ByteTrack tracking on a labelled 1,000-frame video; ONNX export; a FastAPI service in Docker. Stretch: a label-efficiency curve or active learning. Out of scope: faces, tracking people, and training a backbone from scratch.

**Architecture.** Images go from the labelling tool into a versioned dataset that trains the detector. At inference the service runs the exported detector with ONNX Runtime, sends its boxes to SAM 2 as prompts for masks, and for video hands each frame's boxes to ByteTrack, which links them into tracks with stable ids. An offline evaluator scores detection with COCO-style mAP and tracking with TrackEval.

**Stack.** Python, PyTorch, Ultralytics (YOLO and RT-DETR), SAM 2, ByteTrack, TrackEval, a labelling tool such as Label Studio or CVAT, ONNX Runtime, FastAPI and Docker.

**Milestones.** Dataset and labels (16 h) · Baselines and fine-tune (20 h) · Masks and tracking (18 h) · Export and serve (16 h) · Stretch: label efficiency (10 h) · Total 80 h.

**Done when.** The fine-tuned detector beats both baselines on your test split, with mAP reported per class. Tracking is scored with HOTA, MOTA and IDF1 on the labelled video, with one failure case explained. The service returns boxes and masks for an uploaded image, and the README has the CPU and GPU latency table.

**Measure and report.** mAP at IoU 0.5 and averaged over 0.5–0.95, per class, for the zero-shot detector, the COCO-pretrained model and both fine-tuned models; HOTA, MOTA and IDF1 on the video; p50 and p99 latency on CPU and GPU at 640 px, with and without masks; the hours spent labelling.

**Pitfalls.** Random splits leak near-duplicate frames into the test set, so split by scene or by day. Tuning thresholds on the test split. Comparing models at different input sizes. Timing the first call, which includes loading the model. Scoring tracking on detections instead of tracks.

**References.** paper-coco, practice-ultralytics-repo, paper-rt-detr, paper-grounding-dino, paper-sam-2, paper-bytetrack, paper-hota, repo-trackeval, repo-onnxruntime.

**Write-up.** The results table first, then how the dataset was built and split, where the zero-shot model failed, one tracking failure traced frame by frame, and what the label-efficiency curve showed.
