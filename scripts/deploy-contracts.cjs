const fs = require("node:fs");
const path = require("node:path");
const hre = require("hardhat");

async function main() {
  const [deployer] = await hre.ethers.getSigners();
  const MEDToken = await hre.ethers.getContractFactory("MEDToken");
  const initialSupply = hre.ethers.parseUnits("1000000", 18);
  const medToken = await MEDToken.deploy(deployer.address, initialSupply);
  await medToken.waitForDeployment();

  const Settlement = await hre.ethers.getContractFactory("HospitalBillingSettlement");
  const settlement = await Settlement.deploy(await medToken.getAddress());
  await settlement.waitForDeployment();

  const outputFile = path.join(process.cwd(), "data", "contracts", "localhost.json");
  fs.mkdirSync(path.dirname(outputFile), { recursive: true });
  fs.writeFileSync(
    outputFile,
    JSON.stringify(
      {
        chainId: 31337,
        deployedAt: new Date().toISOString(),
        deployer: deployer.address,
        medTokenAddress: await medToken.getAddress(),
        settlementAddress: await settlement.getAddress(),
      },
      null,
      2
    )
  );

  console.log("Contracts deployed:", {
    medTokenAddress: await medToken.getAddress(),
    settlementAddress: await settlement.getAddress(),
  });
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
