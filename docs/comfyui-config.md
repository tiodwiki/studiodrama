# Run in the system's built-in PowerShell
# 1. Wrap ComfyUI as a standard OpenAI API interface
CD C:\ComfyUI
git clone https://github.com/pnyxai/comfyui-openai-api.git
# 2. Enter the directory
CD C:\ComfyUI\comfyui-openai-api\apps\rust\comfyui-openai-api
# 3. Install the Rust toolchain for the ComfyUI OpenAI API proxy
https://rust-lang.org/tools/install/
# 4. Build the ComfyUI OpenAI API proxy (Rust)
cargo clean
cargo build --release
# 5. Start the component — success when the terminal shows: Proxy server listening on 0.0.0.0:8080
./target/release/comfyui-openai-api

# The resulting OpenAI API endpoint: http://127.0.0.1:8080/v1/images/generations

Tutorial put together by community member Mr. Ou (@quan-li-yi-fu) — thanks!
