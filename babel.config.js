export default {
    presets: [
        '@babel/preset-typescript',
        [
            '@babel/preset-env',
            {
                targets: {
                    node: '22.17.0',
                },
            },
        ],
    ],
};
