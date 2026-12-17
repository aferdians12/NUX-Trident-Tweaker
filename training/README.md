# Optional Local LLM Fine-Tuning (LoRA → GGUF for Ollama / llama.cpp)

This folder provides a lightweight synthetic dataset generator and evaluator so you can optionally fine-tune a small 3B–8B instruction model (e.g., `Qwen2.5-3B-Instruct` or `Llama-3.2-3B-Instruct`) on NUX Trident function-calling diffs.

## 1. Generate Synthetic Train / Validation Splits
```bash
node training/generate-synthetic-dataset.mjs
```
Outputs:
- `data/training/train.jsonl` (80%)
- `data/training/val.jsonl` (20%)

If you enabled **Opt-in dataset logging** in Settings, accepted live edits are appended to `data/training-optin.jsonl` and can be merged into `train.jsonl`.

## 2. Evaluate Baseline / Predictions
```bash
node training/evaluate-model.mjs data/training/val.jsonl
```
Reports:
- **Valid-schema rate** (`%` valid JSON + real Trident block/range)
- **Correct-block rate** (`%` targeting the right block)
- **Parameter direction accuracy** (`%` raising/lowering in the requested direction)

## 3. LoRA Fine-Tune (3B–8B) & Export to GGUF
1. Train with Unsloth or HuggingFace `trl` (`SFTTrainer` + LoRA `r=16, alpha=32`, 3 epochs on `train.jsonl`).
2. Merge LoRA weights and export quantized `Q4_K_M` GGUF (`model.save_pretrained_gguf("trident-tweaker", quantization_method="q4_k_m")`).
3. Register in Ollama (stores weights locally, never bundled in TridentAI):
   ```bash
   ollama create trident-tweaker -f Modelfile
   ```
4. Select **Local LLM (Ollama)** in TridentAI **Settings**, set model name to `trident-tweaker`, and enjoy constrained-JSON tone tweaking 100% offline.
