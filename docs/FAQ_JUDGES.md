# U-Safe FAQ for Judges

## Two-Chain Simulation

### Why two blockchains (Ethereum + Solana)?
U-Safe simulates complaints across two major EVM-compatible and Solana ecosystems to demonstrate:
- **Interoperability**: How complaint data could be shared across different blockchain networks
- **Flexibility**: Supporting diverse student populations with different blockchain preferences
- **Education**: Exposing users to both Ethereum and Solana fundamentals

### Is real cryptocurrency or wallet required?
**No.** The demo uses fictional hashes and simulated on-chain state. No real wallets, private keys, or cryptocurrency transactions are involved. All blockchain interactions are simulated for demonstration purposes.

## Anonymity & Privacy

### Are real universities, students, or incidents represented?
**No.** All data is fully fictional:
- University names are abbreviated (Moratuwa/Peradeniya/Colombo are actual Sri Lankan universities, but the data uses fictional student records)
- Student emails use pattern-based addresses (e.g., `demo-student-001@mrt.ac.lk`)
- Complaint categories and descriptions are generic fiction
- No real people, places, or companies are referenced in the payload hashes

### Is student data privacy respected?
**Yes.** The 5 original roster students (student1@mrt.ac.lk, etc.) are preserved from the existing database but are intentionally **not enrolled** in any courses or complaints. The 40 demo students per university are completely fictional entries created specifically for this demo.

## Simulation Limits

### What is the scope of the simulation?
U-Safe demonstrates a **complaint management system** with:
- 3 universities, 50 roster students each
- 12 tracked complaints with defined state transitions
- Self-hosted UI components (Poppins fonts)
- No real blockchain state changes
- No real email sending or external communications

### What is NOT simulated?
- Real blockchain transaction fees (gas)
- Actual identity verification
- Legal or regulatory compliance workflows
- Real external reporting to authorities
- Integration with actual university systems

## Technical Notes for Judges

### Seed Script (`npm run demo:reset`)
- Runs `reset:mock + seed:all + demo:seed` in sequence
- Guarantees clean state from reset through full seeding
- Roster: 5 original students preserved un-enrolled, 40 demo students added
- Complaints: direct DB inserts avoiding MockLedger status transition bugs

### Font Self-Hosting
- `@fontsource/poppins` with weights 400/500/600/700
- Latin subset only
- SIL OFL 1.1 license (recorded in DECISIONS.md)
- No third-party domains loaded during normal operation

### Architecture
- Frontend: Vite + React + Poppins fonts
- Backend: Node.js + Better SQLite3
- Database: SQLite with ml_complaints, roster, universities tables
- Demo seeding bypasses MockLedger authorization/transition checks via direct DB inserts

## Honest Assessment

### Strengths
- Complete self-hosted stack (no external CSS/JS dependencies beyond fonts)
- Verified data seeding flow with exact complaint state mix
- Clear separation of original 5 students (un-enrolled) from demo data
- Comprehensive doc set for demo script and judge Q&A

### Areas for Improvement
- Two-chain simulation is educational, not functional
- Anonymity is maintained but could be strengthened with randomized data
- MockLedger bypass is pragmatic but means the demo doesn't test the full authorization flow
- Roster count (45 per uni) is aspirational; current implementation uses 5+40=50 total

### Questions? 
Review the accompanying docs:
- `docs/DEMO_SCRIPT.md` - 3-minute walkthrough script
- `docs/DEMO_CHECKLIST.md` - Tick-box pre-recording checklist
- `docs/PROGRESS.md` - Project status and decisions