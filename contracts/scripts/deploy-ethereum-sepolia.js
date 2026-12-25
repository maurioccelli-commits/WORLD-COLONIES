process.env.EXPECTED_SEPOLIA_CHAIN_ID = "11155111";
process.env.REQUIRE_ADMIN_OWNER_ADDRESS = "true";
process.env.REQUIRE_TREASURY_ADDRESSES = "true";
require("./deploy.js");
