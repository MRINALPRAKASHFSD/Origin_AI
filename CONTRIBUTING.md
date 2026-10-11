# Contributing to Origin AI

We welcome contributions to Origin AI. This guide outlines our development workflow and code standards.

## Development Setup

1. Fork and clone the repository:

   ```bash
   git clone https://github.com/MRINALPRAKASHFSD/Origin_AI.git
   cd Origin_AI
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Create your local environment configuration:

   ```bash
   cp .env.example .env
   ```

4. Start the development server:
   ```bash
   npm run dev
   ```

## Workflow and Conventions

- **Branch Naming**: Use descriptive prefixes such as `feat/`, `fix/`, `docs/`, `test/`, or `refactor/` (e.g., `feat/add-batch-scan`).
- **Commit Messages**: Follow Conventional Commits:
  - `feat`: User-facing features
  - `fix`: Bug fixes
  - `refactor`: Structural changes without altering behavior
  - `test`: Adding or updating test cases
  - `docs`: Documentation improvements
  - `ci` / `chore`: Infrastructure and configuration updates

## Quality Gates

Before opening a pull request, run all checks locally:

```bash
# Verify formatting
npm run format

# Run linter
npm run lint

# Check TypeScript types
npx tsc --noEmit

# Run unit and integration tests
npm run test

# Verify production build
npm run build
```

Every pull request must pass all automated CI checks before merging.

## Writing Style

All documentation, PR descriptions, and code comments in this repository adhere to plain language:

- Lead with the main point.
- Avoid generic buzzwords or conversational filler.
- Keep explanations concrete, active, and concise.
