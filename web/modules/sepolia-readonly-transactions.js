/* Deliberately blocks every contract write in the Sepolia visual demo. */
(function(){
  const blocked = () => { throw new Error("Esta demo está en modo solo lectura. No se envían transacciones."); };
  window.WC_WORLD_TRANSACTIONS = Object.freeze({
    submitContractCall: blocked,
    submitAtomicBatch: blocked,
    createAdminSafeBatch: blocked
  });
})();