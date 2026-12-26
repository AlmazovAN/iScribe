export const gigaFiles={
  "gigaam-v4-rnnt": {
    "vocab": {
      "url": "https://huggingface.co/istupakov/gigaam-v4-onnx/resolve/8dc5855a691fb7f77081a46bf74c33980647c137/v4_rnnt_e2e_vocab.txt",
      "size": 9982,
      "hash": "4af4f59269ff664ea6a55838b12fa0cb5e07bd5e019202b4d38b3fbc9275e923"
    },
    "decoder": {
      "url": "https://huggingface.co/istupakov/gigaam-v4-onnx/resolve/8dc5855a691fb7f77081a46bf74c33980647c137/v4_rnnt_e2e_decoder.onnx",
      "size": 4620615,
      "hash": "0dff58fd3ae31fb45eee39c31c4b1ceccba22af23ae86cd6363bf87596e6f0e3"
    },
    "joint": {
      "url": "https://huggingface.co/istupakov/gigaam-v4-onnx/resolve/8dc5855a691fb7f77081a46bf74c33980647c137/v4_rnnt_e2e_joint.onnx",
      "size": 2724327,
      "hash": "290ab323122f1c2381168000dc89d8fd172734f1480cf6ad8887353b865bfe4c"
    },
    "encoder": {
      "url": "https://huggingface.co/istupakov/gigaam-v4-onnx/resolve/8dc5855a691fb7f77081a46bf74c33980647c137/v4_rnnt_encoder.int8.onnx",
      "size": 249687548,
      "hash": "2709bd3955d33d3f966e2ede092f957bf629010f48fbc120e3773343d8c7f922"
    }
  },
  "gigaam-multilingual-v2": {
    "vocab": {
      "url": "https://huggingface.co/istupakov/gigaam-multilingual-v2-onnx/resolve/39b9977f675ece233cb98c6a6aad03262bc47165/multilingual_v2_rnnt_e2e_vocab.txt",
      "size": 40401,
      "hash": "0d6873073f5ba056dcd2ecd57654f27ff84c2474c7b399b6d39a9dfecdf533f1"
    },
    "decoder": {
      "url": "https://huggingface.co/istupakov/gigaam-multilingual-v2-onnx/resolve/39b9977f675ece233cb98c6a6aad03262bc47165/multilingual_v2_rnnt_e2e_decoder.onnx",
      "size": 8463177,
      "hash": "d0fc5ba7da7ca46cf844c69efd1c1a3a2b5e41ff36fa24cf46b099871294f34c"
    },
    "joint": {
      "url": "https://huggingface.co/istupakov/gigaam-multilingual-v2-onnx/resolve/39b9977f675ece233cb98c6a6aad03262bc47165/multilingual_v2_rnnt_e2e_joint.onnx",
      "size": 6906577,
      "hash": "0efae86c281d7211912a8c5fd56af6a02fbddb0d2e0ec1566adc406bfd81216b"
    },
    "encoder": {
      "url": "https://huggingface.co/istupakov/gigaam-multilingual-v2-onnx/resolve/39b9977f675ece233cb98c6a6aad03262bc47165/multilingual_v2_rnnt_encoder.int8.onnx",
      "size": 796124069,
      "hash": "dc27136594f12c6584ce9f71e24a09c915056586fb4fdcf124044fd237e3b5cf"
    }
  }
} as const;

// Same pinned publisher/revision as the INT8 encoder; independent content-addressed cache key.
export const gigaFp16Encoder={
 url:'https://huggingface.co/istupakov/gigaam-v4-onnx/resolve/8dc5855a691fb7f77081a46bf74c33980647c137/v4_rnnt_encoder.fp16.onnx',
 size:473611549,hash:'b2aa1f45e7ccbd414373c9e30b9dee0c2b1e87e40deb048df41bf834b1f27f96'
} as const;
