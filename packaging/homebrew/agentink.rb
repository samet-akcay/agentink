class Agentink < Formula
  desc "E-ink Markdown-to-PDF toolkit & paper-in-the-loop review CLI for reMarkable"
  homepage "https://github.com/samet-akcay/agentink"
  url "https://registry.npmjs.org/agentink/-/agentink-0.4.0.tgz"
  sha256 "REPLACE_WITH_NPM_TARBALL_SHA256"
  license "MIT"

  depends_on "node"
  depends_on "poppler"

  def install
    system "npm", "install", *std_npm_args
    bin.install_symlink Dir["#{libexec}/bin/*"]
    generate_completions_from_executable(bin/"agentink", "completion")
  end

  def caveats
    <<~EOS
      AgentInk uses Google Chrome, Chromium, Brave, or Edge for Markdown-to-PDF rendering.
      If you don't already have Chrome installed:
        brew install --cask google-chrome
    EOS
  end

  test do
    assert_match version.to_s, shell_output("#{bin}/agentink --version")
    assert_match "agentink", shell_output("#{bin}/agentink --help")
  end
end
